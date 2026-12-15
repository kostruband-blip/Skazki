import './alias-register'; // первым: резолвит '@/' в скомпилированных роутах
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../app/api/generate-audio/route';
import { resetBudgetMemory } from '../lib/budget';
import { resetRateLimitMemory } from '../lib/rate-limit';

// F-21: интеграционный тест ИМЕННО API-маршрута /api/generate-audio с управляемым
// mock-провайдером (без платных вызовов): таймаут → HTTP 504, ошибка → 502,
// успех → audio/mpeg; частичный MP3 не возвращается успехом.
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

function mockProvider(handler: (url: string, init?: RequestInit) => Promise<Response>, counters: { calls: string[] }) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('api.openai.com')) {
      counters.calls.push(url);
      return handler(url, init);
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;
}

const audioBody = (text: string) =>
  new Request('http://test.local/api/generate-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify({ text, voice: 'nova' }),
  });

beforeEach(() => {
  resetBudgetMemory();
  resetRateLimitMemory();
  Object.assign(process.env, {
    OPENAI_API_KEY: 'sk-test',
    NODE_ENV: 'test',
    RATE_LIMIT_SALT: 'test',
    BUDGET_TTS_CALLS_PER_DAY: '50',
    BUDGET_TTS_CHARS_PER_DAY: '100000',
    TTS_TOTAL_BUDGET_MS: '3000',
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

const longText = 'а'.repeat(8000) + '. Конец.'; // 3 части по CHUNK

test('F-21: медленный mock-провайдер → таймаут части → HTTP 504 (не 502), без MP3', async () => {
  const counters = { calls: [] as string[] };
  globalThis.fetch = mockProvider(async () => {
    await new Promise((r) => setTimeout(r, 6000)); // провайдер висит дольше таймаута части (2с)
    return new Response(new Uint8Array([1]), { status: 200 });
  }, counters);
  const res = await POST(audioBody(longText));
  assert.equal(res.status, 504);
  assert.equal(res.headers.get('Content-Type')?.includes('application/json'), true); // НЕ audio/mpeg
  const body = await res.json() as { error: string };
  assert.ok(body.error.includes('вовремя'));
  assert.equal(counters.calls.length, 1); // следующие части после таймаута НЕ запускались
});

test('F-21: частичный MP3 не возвращается как успех при таймауте второй части', async () => {
  const counters = { calls: [] as string[] };
  let n = 0;
  globalThis.fetch = mockProvider(async () => {
    n += 1;
    if (n === 1) return new Response(new Uint8Array([7, 7]), { status: 200 }); // первая ок
    await new Promise((r) => setTimeout(r, 6000)); // вторая висит дольше таймаута
    return new Response(new Uint8Array([1]), { status: 200 });
  }, counters);
  const res = await POST(audioBody(longText));
  assert.equal(res.status, 504);
  const text = await res.text();
  assert.ok(!text.includes('audio')); // успешный MP3 не выдан
  assert.equal(counters.calls.length, 2); // третья часть не запускалась
});

test('F-21: обычная ошибка провайдера не маскируется под timeout → HTTP 502', async () => {
  const counters = { calls: [] as string[] };
  globalThis.fetch = mockProvider(async () => new Response('server error', { status: 500 }), counters);
  const res = await POST(audioBody('Короткая сказка.'));
  assert.equal(res.status, 502);
  assert.equal(res.headers.get('Content-Type')?.includes('application/json'), true);
  const body = await res.json() as { error: string };
  assert.ok(!body.error.includes('вовремя')); // это не сообщение таймаута
});

test('F-21: успешная генерация по-прежнему возвращает корректный MP3', async () => {
  const counters = { calls: [] as string[] };
  globalThis.fetch = mockProvider(async () => new Response(new Uint8Array([9, 9, 9]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }), counters);
  const res = await POST(audioBody('Короткая сказка.'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'audio/mpeg');
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual(bytes, new Uint8Array([9, 9, 9]));
  assert.equal(counters.calls.length, 1);
});

test('F-21: резерв бюджета корректно закрывается — после 504 новый запрос работает (бюджет не «утекает»)', async () => {
  const counters = { calls: [] as string[] };
  globalThis.fetch = mockProvider(async () => {
    await new Promise((r) => setTimeout(r, 6000));
    return new Response(new Uint8Array([1]), { status: 200 });
  }, counters);
  await POST(audioBody(longText)); // 504, резерв частично удержан
  globalThis.fetch = mockProvider(async () => new Response(new Uint8Array([5]), { status: 200 }), counters);
  const res2 = await POST(audioBody('Ещё одна сказка.'));
  assert.equal(res2.status, 200); // лимитов хватает, повторное списание не произошло
});
