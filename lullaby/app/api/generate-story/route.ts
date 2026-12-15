import OpenAI from 'openai';
import { translate, type Language } from '@/lib/i18n';
import { NextResponse } from 'next/server';
import { allowRequest } from '@/lib/rate-limit';
import { reserveBudget } from '@/lib/budget';
import { demoStory } from '@/lib/demo';
import { topics } from '@/lib/types';
import { validateStoryBody, buildStorySystem, isStoryResponse, STORY_MAX_TEXT, STORY_MAX_TOKENS } from '@/lib/story';
export const maxDuration = 60;
export async function POST(req: Request) {
 try {
  const body = await req.json();
  const input = validateStoryBody(body);
  if (!input) return NextResponse.json({ error: 'Проверьте имя, возраст и тему сказки.' }, { status: 400 });
  if (!process.env.OPENAI_API_KEY) {
   const story = demoStory(input.profile, input.topic, input.continuation, input.language as Language);
   return NextResponse.json({ ...story, demo: true });
  }
  // F-04: сначала per-IP лимит, затем атомарный резерв бюджета (консервативно: 1 вызов + 3000 символов)
  const allowed = await allowRequest(req, 'story');
  if (allowed !== 'ok') return NextResponse.json({ error: allowed === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: allowed === 'limit' ? 429 : 503 });
  const reserved = await reserveBudget('story', { calls: 1, chars: 3000 });
  if (reserved !== 'ok') return NextResponse.json({ error: reserved === 'limit' ? 'Слишком много запросов. Попробуйте позже.' : 'Сервис временно недоступен. Попробуйте позже.' }, { status: reserved === 'limit' ? 429 : 503 });
  try {
   const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 45000, maxRetries: 1 });
   const system = buildStorySystem(input);
   const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
     { role: 'system', content: system },
     { role: 'user', content: JSON.stringify({ profile: input.profile, topic: input.topic === 'custom' ? input.customTopic.trim() : translate(input.language as Language, topics.find((t) => t.id === input.topic)?.title || ''), continuation: input.continuation }) },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.85,
    max_tokens: STORY_MAX_TOKENS,
   });
   const parsed = JSON.parse(response.choices[0]?.message?.content || '{}');
   if (!isStoryResponse(parsed)) throw new Error('Invalid response');
   return NextResponse.json({ title: parsed.title.slice(0, 160), text: parsed.text.slice(0, STORY_MAX_TEXT), demo: false });
  } catch (e) {
   // консервативно удерживаем резерв (вызов уже мог тарифицироваться провайдером)
   void e;
   return NextResponse.json({ error: 'Не удалось создать сказку. Попробуйте ещё раз.' }, { status: 502 });
  }
 } catch { return NextResponse.json({ error: 'Не удалось создать сказку. Попробуйте ещё раз.' }, { status: 502 }); }
}
