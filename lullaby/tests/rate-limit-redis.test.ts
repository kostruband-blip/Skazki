import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startBridge, redisCommand } from './redis-helpers';
import { allowRequest, RATE_LUA } from '../lib/rate-limit';

// F-19: реальное исполнение production Lua-скрипта rate limiter в НАСТОЯЩЕМ Redis.
// allowRequest (настоящий код модуля) ходит через HTTP→RESP мост в формате Upstash REST
// в настоящий redis-server — никакой имитации результата. Запуск:
// REDIS_URL=redis://127.0.0.1:6379 npm run test:redis
const REDIS_URL = process.env.REDIS_URL;
const skip = REDIS_URL ? false : 'требуется REDIS_URL (настоящий Redis)';

const redisPort = REDIS_URL ? Number(new URL(REDIS_URL).port || 6379) : 0;
const req = (xff: string) => new Request('https://x.test/api', { headers: { 'x-forwarded-for': xff } });
const rateKey = (kind: string, ip: string) =>
  `sleepy:${kind}:${crypto.createHmac('sha256', 'test-salt').update(ip).digest('hex')}`;

async function withRedis(fn: (env: Record<string, string | undefined>, bridge: { port: number; fail: (v: boolean) => void }, port: number) => Promise<void>, port: number) {
  const bridge = await startBridge(port);
  const env = {
    NODE_ENV: 'test',
    KV_REST_API_URL: `http://127.0.0.1:${bridge.port}`,
    KV_REST_API_TOKEN: 'test-token',
    RATE_LIMIT_SALT: 'test-salt',
    BUDGET_STORY_CALLS_PER_DAY: '100000',
  };
  try { await fn(env, bridge, port); } finally { bridge.close(); }
}

async function cleanupKeys(port: number) {
  for (const kind of ['story', 'audio']) {
    for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3']) {
      await redisCommand(port, ['DEL', rateKey(kind, ip)]).catch(() => {});
    }
  }
}

test('F-19: первый запрос IP разрешён; до лимита — разрешены; сверх лимита — отклонён', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    for (let i = 1; i <= 8; i++) {
      assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok', `запрос ${i}`);
    }
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'limit');
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'limit');
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: параллельные запросы одного IP не обходят ограничение (атомарность Lua)', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    // 5 заняли
    for (let i = 0; i < 5; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok');
    // 20 параллельных на остаток 3 → ровно 3 ok
    const results = await Promise.all(Array(20).fill(0).map(() => allowRequest(req('203.0.113.1'), 'story', { env })));
    assert.equal(results.filter((r) => r === 'ok').length, 3);
    assert.equal(results.filter((r) => r === 'limit').length, 17);
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: разные IP имеют независимые лимиты', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    for (let i = 0; i < 8; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok');
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'limit');
    assert.equal(await allowRequest(req('203.0.113.2'), 'story', { env }), 'ok'); // сосед не пострадал
    assert.equal(await allowRequest(req('203.0.113.3'), 'audio', { env }), 'ok'); // и тип лимита отдельный
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: после истечения окна (1 час) запрос снова разрешается', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    let now = Date.now();
    for (let i = 0; i < 8; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env, now: () => now }), 'ok');
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env, now: () => now }), 'limit');
    now += 3600001; // окно истекло
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env, now: () => now }), 'ok');
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: TTL устанавливается корректно (~1 час)', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok');
    const ttl = await redisCommand(port, ['PTTL', rateKey('story', '203.0.113.1')]);
    assert.ok(Number(ttl) > 3500000 && Number(ttl) <= 3600000, `TTL=${ttl}`);
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: при недоступности Redis production-режим безопасно отказывает (unavailable)', { skip }, async () => {
  await withRedis(async (env, bridge, port) => {
    await cleanupKeys(port);
    bridge.fail(true);
    const prodEnv = { ...env, NODE_ENV: 'production', VERCEL_ENV: 'production' };
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: prodEnv }), 'unavailable');
    bridge.fail(false);
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: ошибки Redis не переключают на in-memory в production (окно не сбрасывается)', { skip }, async () => {
  await withRedis(async (env, bridge, port) => {
    await cleanupKeys(port);
    const prodEnv = { ...env, NODE_ENV: 'production', VERCEL_ENV: 'production' };
    for (let i = 0; i < 3; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: prodEnv }), 'ok');
    bridge.fail(true);
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: prodEnv }), 'unavailable'); // НЕ memory
    bridge.fail(false);
    // счётчик продолжается с того же места (5 осталось из 8) — память не подхватывала
    for (let i = 0; i < 5; i++) assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: prodEnv }), 'ok', `после восстановления ${i + 1}`);
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env: prodEnv }), 'limit');
    await cleanupKeys(port);
  }, redisPort);
});

test('F-19: временные тестовые ключи удаляются после тестов', { skip }, async () => {
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok');
    await cleanupKeys(port);
    const v = await redisCommand(port, ['EXISTS', rateKey('story', '203.0.113.1')]);
    assert.equal(Number(v), 0);
  }, redisPort);
});

test('F-19: исполняется именно production Lua (а не имитация)', { skip }, async () => {
  assert.ok(RATE_LUA.includes('ZREMRANGEBYSCORE') && RATE_LUA.includes('ZADD') && RATE_LUA.includes('PEXPIRE'));
  await withRedis(async (env, _b, port) => {
    await cleanupKeys(port);
    assert.equal(await allowRequest(req('203.0.113.1'), 'story', { env }), 'ok');
    await cleanupKeys(port);
  }, redisPort);
});
