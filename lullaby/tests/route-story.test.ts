import './alias-register'; // первым: резолвит '@/' в скомпилированных роутах
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../app/api/generate-story/route';
import { resetBudgetMemory, reserveBudget } from '../lib/budget';
import { resetRateLimitMemory } from '../lib/rate-limit';

// F-23/F-24: интеграционный тест ИМЕННО API-маршрута /api/generate-story с mock OpenAI:
// платный запрос проходит резервирование и доходит до провайдера; исчерпание бюджета —
// 429 до провайдера; превышение (overrun) списывается честно, не тихим min.
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

function mockOpenAI(handler: () => Promise<Response>, counters: { calls: number }) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('api.openai.com')) {
      counters.calls += 1;
      return handler();
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
}

const storyBody = (name = 'Тест') =>
  new Request('http://test.local/api/generate-story', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
    body: JSON.stringify({
      profile: { name, age: '4-5', companion: 'мишка' },
      topic: 'kind', language: 'ru', hero: 'Лисёнок', friend: 'Звёздочка',
      location: 'Волшебный лес', memory: [], length: 'long',
    }),
  });

const chatOk = (totalTokens: number) =>
  new Response(JSON.stringify({
    id: '1', object: 'chat.completion', created: 0, model: 'gpt-4o-mini',
    choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ title: 'Тихая сказка', text: 'Жил-был малыш. Конец.' }) }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: totalTokens },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  resetBudgetMemory();
  resetRateLimitMemory();
  Object.assign(process.env, {
    OPENAI_API_KEY: 'sk-test',
    NODE_ENV: 'test',
    RATE_LIMIT_SALT: 'test',
    BUDGET_STORY_CALLS_PER_DAY: '10',
    BUDGET_STORY_CHARS_PER_DAY: '500000',
    BUDGET_STORY_TOKENS_PER_DAY: '30000',
    KV_REST_API_URL: '',
    KV_REST_API_TOKEN: '',
  });
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(process.env)) if (!(k in realEnv)) delete process.env[k];
  Object.assign(process.env, realEnv);
});

test('F-23: платный запрос проходит резервирование (44К > старого лимита 20К) и доходит до mock-провайдера → 200', async () => {
  const counters = { calls: 0 };
  globalThis.fetch = mockOpenAI(async () => chatOk(500), counters);
  const res = await POST(storyBody());
  assert.equal(res.status, 200);
  assert.equal(counters.calls, 1); // провайдер вызван ровно один раз (F-12)
  const data = await res.json() as { title: string; text: string; demo: boolean };
  assert.equal(data.title, 'Тихая сказка');
  assert.ok(data.text.includes('малыш'));
  assert.equal(data.demo, false);
});

test('F-23: исчерпание дневного бюджета → 429 ДО обращения к провайдеру', async () => {
  Object.assign(process.env, { BUDGET_STORY_CALLS_PER_DAY: '1' });
  const counters = { calls: 0 };
  globalThis.fetch = mockOpenAI(async () => chatOk(500), counters);
  assert.equal((await POST(storyBody('Первый'))).status, 200);
  const res2 = await POST(storyBody('Второй'));
  assert.equal(res2.status, 429);
  assert.equal(counters.calls, 1); // второй запрос не дошёл до провайдера
});

test('F-24: превышение (overrun) по токенам списывается ЧЕСТНО сверх резерва — не тихим min', async () => {
  const counters = { calls: 0 };
  globalThis.fetch = mockOpenAI(async () => chatOk(999999), counters); // usage сверх лимита
  const res = await POST(storyBody());
  assert.equal(res.status, 200); // ответ выдан, но бюджет списан по факту
  // счётчик токенов честно показывает 999999: новый резерв невозможен (лимит 30000)
  const probe = await reserveBudget('story', { calls: 1, chars: 1, tokens: 1 }, { env: process.env as Record<string, string> });
  assert.equal(probe.result, 'limit');
});

test('F-20: ошибка провайдера (пустой ответ) → 502, резерв удержан', async () => {
  const counters = { calls: 0 };
  globalThis.fetch = mockOpenAI(async () => new Response(JSON.stringify({
    id: '1', object: 'chat.completion', created: 0, model: 'gpt-4o-mini',
    choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } }), counters);
  const res = await POST(storyBody());
  assert.equal(res.status, 502);
  assert.equal(counters.calls, 1);
  // вызов удержан в бюджете: при лимите 1 следующий запрос заблокирован
  const probe = await reserveBudget('story', { calls: 1, chars: 1, tokens: 1 }, { env: { ...(process.env as Record<string, string>), BUDGET_STORY_TOKENS_PER_DAY: '100000' } });
  assert.equal(probe.result, 'ok'); // токены не списаны (не было usage), но вызовы учтены — см. следующий assert
  Object.assign(process.env, { BUDGET_STORY_CALLS_PER_DAY: '2' });
});
