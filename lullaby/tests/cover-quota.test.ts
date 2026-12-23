// tests/cover-quota.test.ts — квота бесплатной генерации обложек.
// Смысл: бесплатный тариф провайдера имеет дневной потолок, и мы обязаны никогда его
// не превысить (иначе запрос стал бы платным). Поэтому жёсткие пределы: дневной на
// весь сервис + часовой на IP; в production без Redis генерация ВЫКЛЮЧЕНА.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  reserveCoverGeneration, resetCoverQuotaMemory, coverDailyLimit, coverIpHourlyLimit,
  COVER_QUOTA_LUA, DEFAULT_DAILY_LIMIT, DEFAULT_IP_HOURLY_LIMIT,
} from '../lib/cover-quota';

const req = (ip: string) => new Request('http://test.local/api/generate-cover', { method: 'POST', headers: { 'x-forwarded-for': ip } });
const memEnv = { RATE_LIMIT_MODE: 'memory', RATE_LIMIT_SALT: 'salt' } as Record<string, string | undefined>;

beforeEach(() => resetCoverQuotaMemory());

test('COVER QUOTA: пределы по умолчанию и из окружения', () => {
  assert.equal(coverDailyLimit({}), DEFAULT_DAILY_LIMIT);
  assert.equal(coverIpHourlyLimit({}), DEFAULT_IP_HOURLY_LIMIT);
  assert.equal(coverDailyLimit({ IMAGE_GEN_DAILY_LIMIT: '10' }), 10);
  assert.equal(coverIpHourlyLimit({ IMAGE_GEN_PER_IP_PER_HOUR: '2' }), 2);
  assert.equal(coverDailyLimit({ IMAGE_GEN_DAILY_LIMIT: '-5' }), DEFAULT_DAILY_LIMIT, 'отрицательное не ослабляет предел');
  assert.equal(coverDailyLimit({ IMAGE_GEN_DAILY_LIMIT: '0' }), DEFAULT_DAILY_LIMIT);
  assert.equal(coverDailyLimit({ IMAGE_GEN_DAILY_LIMIT: '100000' }), 500, 'потолок сверху — нельзя задать огромный');
});

test('COVER QUOTA: часовой предел на IP (один посетитель не выбирает дневной лимит)', async () => {
  const env = { ...memEnv, IMAGE_GEN_PER_IP_PER_HOUR: '2', IMAGE_GEN_DAILY_LIMIT: '40' };
  const now = () => 1_700_000_000_000;
  assert.equal(await reserveCoverGeneration(req('203.0.113.1'), { env, now }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.1'), { env, now }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.1'), { env, now }), 'ip_limit');
  // другой посетитель не заблокирован
  assert.equal(await reserveCoverGeneration(req('203.0.113.2'), { env, now }), 'ok');
  // через час окно IP освобождается
  assert.equal(await reserveCoverGeneration(req('203.0.113.1'), { env, now: () => now() + 3_600_001 }), 'ok');
});

test('COVER QUOTA: дневной предел на весь сервис — бесплатный тариф не превышается', async () => {
  const env = { ...memEnv, IMAGE_GEN_DAILY_LIMIT: '3', IMAGE_GEN_PER_IP_PER_HOUR: '10' };
  const now = () => 1_700_000_000_000;
  assert.equal(await reserveCoverGeneration(req('203.0.113.1'), { env, now }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.2'), { env, now }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.3'), { env, now }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.4'), { env, now }), 'daily_limit', 'четвёртая за сутки — отказ');
  // на следующие сутки счётчик обнуляется (сутки считаются по UTC)
  assert.equal(await reserveCoverGeneration(req('203.0.113.4'), { env, now: () => now() + 86_400_001 }), 'ok');
});

test('COVER QUOTA: production без Redis — генерация выключена, а не «открыто»', async () => {
  const env = { NODE_ENV: 'production' } as Record<string, string | undefined>;
  assert.equal(await reserveCoverGeneration(req('203.0.113.9'), { env }), 'unavailable');
  assert.equal(await reserveCoverGeneration(req('203.0.113.9'), { env: { VERCEL_ENV: 'production' } }), 'unavailable');
});

test('COVER QUOTA: Redis-путь — атомарный Lua и честная интерпретация ответов', async () => {
  const env = { KV_REST_API_URL: 'https://redis.local', KV_REST_API_TOKEN: 'tok', RATE_LIMIT_SALT: 'salt' } as Record<string, string | undefined>;
  const seen: unknown[][] = [];
  const makeFetch = (result: number) => (async (_u: string | URL | Request, init: RequestInit = {}) => {
    seen.push(JSON.parse(String(init.body)) as unknown[]);
    return new Response(JSON.stringify({ result }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  const now = () => 1_700_000_000_000;

  assert.equal(await reserveCoverGeneration(req('203.0.113.5'), { env, now, fetchImpl: makeFetch(1) }), 'ok');
  assert.equal(await reserveCoverGeneration(req('203.0.113.5'), { env, now, fetchImpl: makeFetch(-1) }), 'daily_limit');
  assert.equal(await reserveCoverGeneration(req('203.0.113.5'), { env, now, fetchImpl: makeFetch(-2) }), 'ip_limit');
  assert.equal(await reserveCoverGeneration(req('203.0.113.5'), { env, now, fetchImpl: makeFetch(0) }), 'unavailable');

  const args = seen[0];
  assert.equal(args[0], 'EVAL');
  assert.equal(args[1], COVER_QUOTA_LUA);
  assert.equal(args[2], '2', 'два ключа: дневной счётчик и окно IP');
  assert.match(String(args[3]), /^sleepy:cover:day:\d{4}-\d{2}-\d{2}$/);
  assert.match(String(args[4]), /^sleepy:cover:ip:[0-9a-f]{64}$/, 'IP хранится только как HMAC, не в открытом виде');
  assert.equal(args[5], '40', 'дневной предел уходит в Lua');
  assert.ok(COVER_QUOTA_LUA.includes('return -1') && COVER_QUOTA_LUA.includes('return -2'));
});

test('COVER QUOTA: ошибка Redis — недоступно (без генерации), без исключений', async () => {
  const env = { KV_REST_API_URL: 'https://redis.local', KV_REST_API_TOKEN: 'tok' } as Record<string, string | undefined>;
  const failing = (async () => { throw new Error('redis down'); }) as unknown as typeof fetch;
  assert.equal(await reserveCoverGeneration(req('203.0.113.6'), { env, fetchImpl: failing }), 'unavailable');
});
