import { type Language } from '@/lib/i18n';
import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
import { reserveBudget, settleBudget } from '@/lib/budget';
import { demoStory } from '@/lib/demo';
import { validateStoryBody, buildStorySystem, buildStoryUser, computeStoryUsed, isStoryResponse, STORY_MAX_TEXT, STORY_MAX_TOKENS, STORY_RAW_MAX, estimateStoryReserve, STORY_RESERVE_JSON_OVERHEAD } from '@/lib/story';
import { createOpenAIClient } from '@/lib/openai-client';
import { guardBodySize, parseJsonBody } from '@/lib/guard';
export const maxDuration = 60;
export async function POST(req: Request) {
 try {
  // F-16/F-18: потоковое чтение тела → лимит по IP → разбор JSON (для платного пути)
  const sized = await guardBodySize(req, 32768);
  if (!sized.ok) return NextResponse.json({ error: sized.error }, { status: sized.status });
  const hasKey = !!process.env.OPENAI_API_KEY;
  if (hasKey) {
   const allowed = await allowRequest(req, 'story');
   if (allowed !== 'ok') return NextResponse.json({ error: allowed === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: allowed === 'limit' ? 429 : 503 });
  }
  const parsed = parseJsonBody<Record<string, unknown>>(sized.raw);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = validateStoryBody(parsed.body);
  if (!input) return NextResponse.json({ error: 'Проверьте имя, возраст и тему сказки.' }, { status: 400 });
  if (!hasKey) {
   const story = demoStory(input.profile, input.topic, input.continuation, input.language as Language);
   return NextResponse.json({ ...story, demo: true });
  }
  // F-17/F-20: резерв по реальному промпту (та же строка уходит провайдеру) + лимит сырого ответа
  const reserve = estimateStoryReserve(input);
  const reserved = await reserveBudget('story', { calls: 1, chars: reserve.chars, tokens: reserve.tokens });
  if (reserved.result !== 'ok') return NextResponse.json({ error: reserved.result === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: reserved.result === 'limit' ? 429 : 503 });
  const system = buildStorySystem(input);
  const userContent = buildStoryUser(input);
  try {
   const client = createOpenAIClient(process.env.OPENAI_API_KEY!);
   const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
     { role: 'system', content: system },
     { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.85,
    max_tokens: STORY_MAX_TOKENS,
   });
   // F-20: потребление считается по СЫРОМУ ответу (JSON-экранирование учтено), до обрезки
   const rawContent = response.choices[0]?.message?.content || '';
   if (rawContent.length > STORY_RAW_MAX) throw new Error('Response over hard limit');
   const parsedRes = JSON.parse(rawContent);
   if (!isStoryResponse(parsedRes)) throw new Error('Invalid response');
   const usedChars = computeStoryUsed(system, userContent, rawContent);
   const usageTokens = response.usage?.total_tokens;
   const usedTokens = typeof usageTokens === 'number' && usageTokens >= 0 ? usageTokens : reserve.tokens;
   // F-20/F-24: превышение фиксируется ЯВНО; списывается ФАКТ целиком (без тихого
   // Math.min) — settle вернёт 'overrun', превышение не проходит как обычное списание
   const settleResult = await settleBudget('story', reserved.id, {
    calls: 1,
    chars: usedChars,
    tokens: usedTokens,
   });
   if (settleResult === 'overrun') {
    console.warn(JSON.stringify({ evt: 'budget-overrun', kind: 'story', usedChars, reserveChars: reserve.chars, usedTokens, reserveTokens: reserve.tokens }));
   }
   return NextResponse.json({ title: parsedRes.title.slice(0, 160), text: parsedRes.text.slice(0, STORY_MAX_TEXT), demo: false });
  } catch {
   // F-17: при ошибке удерживаем весь резерв (вызов мог тарифицироваться); settle — ровно один раз
   await settleBudget('story', reserved.id, { calls: 1, chars: reserve.chars, tokens: reserve.tokens });
   return NextResponse.json({ error: 'Не удалось создать сказку. Попробуйте ещё раз.' }, { status: 502 });
  }
 } catch { return NextResponse.json({ error: 'Не удалось создать сказку. Попробуйте ещё раз.' }, { status: 502 }); }
}
