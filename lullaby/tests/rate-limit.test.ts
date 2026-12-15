import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { allowRequest, resetRateLimitMemory } from '../lib/rate-limit';

const DEV_ENV = { NODE_ENV: 'test', RATE_LIMIT_SALT: 'test-salt' };
const PROD_ENV = { NODE_ENV: 'production', VERCEL_ENV: 'production' };
const PROD_ENV_REDIS = { ...PROD_ENV, KV_REST_API_URL: 'https://redis.example', KV_REST_API_TOKEN: 'tok' };
const req = (xff: string | null) => new Request('https://x.test/api', { headers: xff ? { 'x-forwarded-for': xff } : {} });

beforeEach(() => resetRateLimitMemory());

test('лимит на IP достигается: 8 запросов story проходят, 9-й — limit', async () => {
  const results: string[] = [];
  for (let i = 0; i < 9; i++) results.push(await allowRequest(req('203.0.113.1'), 'story', { env: DEV_ENV }));
  assert.deepEqual(results.slice(0, 8), Array(8).fill('ok'));
  assert.equal(results[8], 'limit');
});

test('разные IP не мешают друг другу', async () => {
  for (let i = 0; i < 8; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: DEV_ENV }), 'ok');
  assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: DEV_ENV }), 'limit');
  assert.equal(await allowRequest(req('203.0.113.2'), 'story', { env: DEV_ENV }), 'ok');
});

test('подмена X-Forwarded-For не открывает новый «IP»: правый элемент один и тот же', async () => {
  for (let i = 0; i < 8; i++) assert.equal(await allowRequest(req(`1.2.3.${i}, 203.0.113.7`), 'story', { env: DEV_ENV }), 'ok');
  assert.equal(await allowRequest(req('9.9.9.9, 203.0.113.7'), 'story', { env: DEV_ENV }), 'limit');
});

test('заголовок IP отсутствует → общий бакет unknown также лимитируется', async () => {
  for (let i = 0; i < 8; i++) assert.equal(await allowRequest(req(null), 'story', { env: DEV_ENV }), 'ok');
  assert.equal(await allowRequest(req(null), 'story', { env: DEV_ENV }), 'limit');
});

test('production без Redis: безопасный отказ (unavailable), НЕ fail-open', async () => {
  assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: PROD_ENV }), 'unavailable');
  assert.equal(await allowRequest(req('203.0.113.1'), 'audio', { env: PROD_ENV }), 'unavailable');
});

test('production: Redis недоступен (сеть) → unavailable', async () => {
  const fetchImpl = async () => { throw new Error('network down'); };
  assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: PROD_ENV_REDIS, fetchImpl: fetchImpl as typeof fetch }), 'unavailable');
});

test('production + Redis: атомарный EVAL, ответ 0 → limit', async () => {
  const calls: unknown[][] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    calls.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ result: 0 }) };
  }) as unknown as typeof fetch;
  assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: PROD_ENV_REDIS, fetchImpl }), 'limit');
  assert.equal(calls.length, 1);
  const body = calls[0] as string[];
  assert.equal(body[0], 'EVAL');
  assert.equal(body[2], '1');
});

test('параллельные запросы одного IP упираются в лимит предсказуемо', async () => {
  const results = await Promise.all(Array(10).fill(0).map(() => allowRequest(req('203.0.113.5'), 'audio', { env: DEV_ENV })));
  assert.equal(results.filter((r) => r === 'ok').length, 12 > 10 ? 10 : 10); // audio: 12/час — все 10 проходят
  const more = await Promise.all(Array(5).fill(0).map(() => allowRequest(req('203.0.113.5'), 'audio', { env: DEV_ENV })));
  assert.equal(more.filter((r) => r === 'ok').length, 2); // 10 + 2 = 12, остальные limit
  assert.equal(more.filter((r) => r === 'limit').length, 3);
});
