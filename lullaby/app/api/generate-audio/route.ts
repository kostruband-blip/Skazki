import OpenAI from 'openai';
import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
import { reserveBudget, releaseBudget } from '@/lib/budget';
import { planTts, TTS_MAX_TEXT } from '@/lib/tts';
export const maxDuration = 60;
export async function POST(req: Request) {
 try {
  const { text, voice = 'nova', speed = 0.85 } = await req.json();
  if (typeof text !== 'string' || !text.trim() || text.length > TTS_MAX_TEXT || !['nova', 'shimmer'].includes(voice)) return NextResponse.json({ error: 'Проверьте текст сказки.' }, { status: 400 });
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: 'Демо-режим: используйте голос браузера.', demo: true }, { status: 503 });
  const allowed = await allowRequest(req, 'audio');
  if (allowed !== 'ok') return NextResponse.json({ error: allowed === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: allowed === 'limit' ? 429 : 503 });
  // F-04.3: бюджет по фактическим внешним вызовам — резерв ДО запуска, атомарно.
  const plan = planTts(text);
  const reserved = await reserveBudget('audio', { calls: plan.calls, chars: plan.chars });
  if (reserved !== 'ok') return NextResponse.json({ error: reserved === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: reserved === 'limit' ? 429 : 503 });
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 45000, maxRetries: 1 });
  const rate = typeof speed === 'number' && speed >= 0.5 && speed <= 1.5 ? speed : 0.85;
  const buffers: Uint8Array[] = [];
  for (let i = 0; i < plan.parts.length; i++) {
   try {
    const audio = await client.audio.speech.create({ model: 'tts-1', voice, input: plan.parts[i], response_format: 'mp3', speed: rate });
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
