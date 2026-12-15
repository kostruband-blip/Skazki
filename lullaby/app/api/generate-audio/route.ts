import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
import { reserveBudget, settleBudget } from '@/lib/budget';
import { planTts, synthesizeTts, ttsTotalBudgetMs, TTS_MAX_TEXT, TTS_OVERHEAD_PER_CALL } from '@/lib/tts';
import { createOpenAIClient } from '@/lib/openai-client';
import { guardBodySize, parseJsonBody } from '@/lib/guard';
export const maxDuration = 60;
export async function POST(req: Request) {
 try {
  // F-16/F-18: потоковое чтение тела → лимит по IP → разбор JSON (для платного пути)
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
  const reserved = await reserveBudget('audio', { calls: plan.calls, chars: plan.chars, tokens: 0 });
  if (reserved.result !== 'ok') return NextResponse.json({ error: reserved.result === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: reserved.result === 'limit' ? 429 : 503 });
  // F-12: maxRetries 0 — одна отправка части = один тарифицируемый вызов
  const client = createOpenAIClient(process.env.OPENAI_API_KEY!);
  const rate = typeof speed === 'number' && speed >= 0.5 && speed <= 1.5 ? speed : 0.85;
  // F-15: общий deadline; части синтезируются последовательно с таймаутом остатка
  const run = await synthesizeTts(
   plan,
   async (part, timeoutMs) => {
    const audio = await client.audio.speech.create(
     { model: 'tts-1', voice: voice as 'nova' | 'shimmer', input: part, response_format: 'mp3', speed: rate },
     { timeout: timeoutMs },
    );
    return new Uint8Array(await audio.arrayBuffer());
   },
   { deadlineAt: Date.now() + ttsTotalBudgetMs(process.env) },
  );
  const sentChars = plan.parts.slice(0, run.sentCalls).reduce((n, p) => n + p.length, 0) + TTS_OVERHEAD_PER_CALL * run.sentCalls;
  if (!run.ok) {
   // F-04.3/F-15: списываем только отправленные вызовы; неполный файл НЕ отдаётся
   await settleBudget('audio', reserved.id, { calls: run.sentCalls, chars: sentChars, tokens: 0 });
   return NextResponse.json({ error: run.kind === 'timeout' ? 'Не удалось озвучить сказку вовремя. Попробуйте ещё раз.' : 'Не удалось озвучить сказку. Попробуйте ещё раз.' }, { status: run.kind === 'timeout' ? 504 : 502 });
  }
  await settleBudget('audio', reserved.id, { calls: plan.calls, chars: plan.chars, tokens: 0 });
  return new Response(run.data as unknown as BodyInit, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
 } catch { return NextResponse.json({ error: 'Не удалось озвучить сказку. Попробуйте ещё раз.' }, { status: 502 }); }
}
