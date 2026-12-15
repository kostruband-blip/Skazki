import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
import { reserveBudget, releaseBudget } from '@/lib/budget';
import { planTts, partTimeoutMs, canStartPart, TTS_TOTAL_BUDGET_MS, TTS_MAX_TEXT } from '@/lib/tts';
import { createOpenAIClient } from '@/lib/openai-client';
import { guardBodySize, parseJsonBody } from '@/lib/guard';
export const maxDuration = 60;
export async function POST(req: Request) {
 try {
  // F-16: размер тела → лимит по IP → разбор JSON (для платного пути)
  const sized = await guardBodySize(req, 65536);
  if (!sized.ok) return NextResponse.json({ error: sized.error }, { status: sized.status });
  const hasKey = !!process.env.OPENAI_API_KEY;
  if (hasKey) {
   const allowed = await allowRequest(req, 'audio');
   if (allowed !== 'ok') return NextResponse.json({ error: allowed === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: allowed === 'limit' ? 429 : 503 });
  }
  const parsed = parseJsonBody<Record<string, unknown>>(sized.raw);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { text, voice = 'nova', speed = 0.85 } = parsed.body as { text?: unknown; voice?: unknown; speed?: unknown };
  if (typeof text !== 'string' || !text.trim() || text.length > TTS_MAX_TEXT || !['nova', 'shimmer'].includes(voice as string)) return NextResponse.json({ error: 'Проверьте текст сказки.' }, { status: 400 });
  if (!hasKey) return NextResponse.json({ error: 'Демо-режим: используйте голос браузера.', demo: true }, { status: 503 });
  // F-04.3: бюджет по фактическим внешним вызовам — резерв ДО запуска, атомарно.
  const plan = planTts(text);
  const reserved = await reserveBudget('audio', { calls: plan.calls, chars: plan.chars });
  if (reserved !== 'ok') return NextResponse.json({ error: reserved === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: reserved === 'limit' ? 429 : 503 });
  // F-12: maxRetries 0 — одна отправка части = один тарифицируемый вызов
  const client = createOpenAIClient(process.env.OPENAI_API_KEY!);
  const rate = typeof speed === 'number' && speed >= 0.5 && speed <= 1.5 ? speed : 0.85;
  const deadline = Date.now() + TTS_TOTAL_BUDGET_MS;
  const buffers: Uint8Array[] = [];
  for (let i = 0; i < plan.parts.length; i++) {
   const remaining = deadline - Date.now();
   if (!canStartPart(remaining)) {
    // F-15: времени не хватает — контролируемый отказ, НЕ обрыв функции
    await releaseBudget('audio', { calls: plan.calls - i, chars: plan.chars - (plan.parts.slice(0, i).reduce((n, p) => n + p.length, 0) + 250 * i) });
    return NextResponse.json({ error: 'Не удалось озвучить сказку вовремя. Попробуйте ещё раз.' }, { status: 504 });
   }
   try {
    const audio = await client.audio.speech.create(
     { model: 'tts-1', voice: voice as 'nova' | 'shimmer', input: plan.parts[i], response_format: 'mp3', speed: rate },
     { timeout: partTimeoutMs(remaining) }, // F-15: таймаут части — оставшееся время
    );
    buffers.push(new Uint8Array(await audio.arrayBuffer()));
   } catch {
    // F-04.3: частичная ошибка — списываем только отправленные вызовы/символы,
    // пользователю НЕ отдаём неполный файл.
    const sentCalls = i + 1;
    const sentChars = plan.parts.slice(0, sentCalls).reduce((n, p) => n + p.length, 0) + (250 * sentCalls);
    await releaseBudget('audio', { calls: plan.calls - sentCalls, chars: plan.chars - sentChars });
    return NextResponse.json({ error: 'Не удалось озвучить сказку. Попробуйте ещё раз.' }, { status: 502 });
   }
  }
  const total = buffers.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of buffers) { out.set(b, off); off += b.length; }
  return new Response(out, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
 } catch { return NextResponse.json({ error: 'Не удалось озвучить сказку. Попробуйте ещё раз.' }, { status: 502 }); }
}
