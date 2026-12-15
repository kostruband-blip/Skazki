import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redisCommand, startBridge } from './redis-helpers';
import { reserveBudget, settleBudget, RESERVE_LUA, SETTLE_LUA } from '../lib/budget';

// F-04.3/F-17/аудит: реальное исполнение Lua-скриптов бюджета в НАСТОЯЩЕМ Redis
// и конкурентное резервирование. Тест поднимает HTTP→RESP мост в формате
// Upstash REST и прогоняет НАСТОЯЩИЙ код budget.ts против настоящего redis-server.
// Запуск: REDIS_URL=redis://127.0.0.1:6379 npm run test:redis
const REDIS_URL = process.env.REDIS_URL;
const skip = REDIS_URL ? false : 'требуется REDIS_URL (настоящий Redis)';

async function withRealRedis(fn: (env: Record<string, string | undefined>, redisPort: number) => Promise<void>, redisPort: number) {
  const bridge = await startBridge(redisPort);
  const env = {
    NODE_ENV: 'test',
    KV_REST_API_URL: `http://127.0.0.1:${bridge.port}`,
    KV_REST_API_TOKEN: 'test-token',
    BUDGET_STORY_CALLS_PER_DAY: '10',
    BUDGET_STORY_CHARS_PER_DAY: '100000',
    BUDGET_STORY_TOKENS_PER_DAY: '100000',
    BUDGET_TTS_CALLS_PER_DAY: '10',
    BUDGET_TTS_CHARS_PER_DAY: '100000',
    RATE_LIMIT_SALT: 'test',
  };
  try { await fn(env, redisPort); } finally { bridge.close(); }
}

const redisPort = REDIS_URL ? Number(new URL(REDIS_URL).port || 6379) : 0;
const today = () => new Date().toISOString().slice(0, 10);
const baseKeys = ['sleepy:budget:story:chars', 'sleepy:budget:story:calls', 'sleepy:budget:story:tokens', 'sleepy:budget:audio:chars', 'sleepy:budget:audio:calls', 'sleepy:budget:audio:tokens'].map((k) => `${k}:${today()}`);
const resvPrefix = `sleepy:budget:resv:*:${today()}`;

async function cleanup(port: number) {
  for (const k of baseKeys) await redisCommand(port, ['DEL', k]);
  // временные ключи резервов удаляются после тестов
  const keys: string[] = [];
  let cursor = '0';
  do {
    const reply = await redisCommand(port, ['SCAN', cursor, 'MATCH', resvPrefix, 'COUNT', '100']) as [string, string[]];
    cursor = reply[0];
    keys.push(...(reply[1] || []));
  } while (cursor !== '0');
  for (const k of keys) await redisCommand(port, ['DEL', k]);
}

test('настоящий Redis: Lua-резерв/финализация работают по-настоящему (возврат излишка)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const r = await reserveBudget('story', { calls: 1, chars: 100, tokens: 50 }, { env });
    assert.equal(r.result, 'ok');
    assert.equal((await reserveBudget('story', { calls: 20, chars: 10 }, { env })).result, 'limit'); // лимит вызовов
    if (r.result !== 'ok') throw new Error('no id');
    assert.equal(await settleBudget('story', r.id, { calls: 1, chars: 50, tokens: 25 }, { env }), 'settled');
    assert.equal((await reserveBudget('story', { calls: 1, chars: 50 }, { env })).result, 'ok');
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: повторный settle — no-op (GETDEL, нет двойного освобождения)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const r = await reserveBudget('story', { calls: 1, chars: 100 }, { env });
    if (r.result !== 'ok') throw new Error('no id');
    assert.equal(await settleBudget('story', r.id, { calls: 1, chars: 0 }, { env }), 'settled');
    assert.equal(await settleBudget('story', r.id, { calls: 1, chars: 0 }, { env }), 'noop'); // второй раз — пусто
    const used = await redisCommand(port, ['GET', `sleepy:budget:story:chars:${today()}`]);
    assert.equal(Number(used), 0); // вернулся весь резерв ровно один раз
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: F-24 overrun — settle с фактом сверх резерва списывается честно (ответ 2)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const env2 = { ...env, BUDGET_STORY_CHARS_PER_DAY: '10000', BUDGET_STORY_CALLS_PER_DAY: '10', BUDGET_STORY_TOKENS_PER_DAY: '10000' };
    const r = await reserveBudget('story', { calls: 1, chars: 100, tokens: 50 }, { env: env2 });
    if (r.result !== 'ok') throw new Error('no id');
    // факт сверх резерва → статус 'overrun' (Lua вернул 2), списан ФАКТ целиком
    assert.equal(await settleBudget('story', r.id, { calls: 1, chars: 5000, tokens: 300 }, { env: env2 }), 'overrun');
    const usedChars = await redisCommand(port, ['GET', `sleepy:budget:story:chars:${today()}`]);
    assert.equal(Number(usedChars), 5000); // не 100 (тихий min) — честный учёт
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: отрицательная заявка отклоняется Lua (-3 → limit)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    assert.equal((await reserveBudget('story', { calls: -1, chars: 10 }, { env })).result, 'limit');
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: 20 параллельных резервов при бюджете 10 — ровно 10 проходят (атомарность Lua)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const results = await Promise.all(
      Array(20).fill(0).map(() => reserveBudget('story', { calls: 1, chars: 10 }, { env })),
    );
    assert.equal(results.filter((r) => r.result === 'ok').length, 10);
    assert.equal(results.filter((r) => r.result === 'limit').length, 10);
    const used = await redisCommand(port, ['GET', `sleepy:budget:story:calls:${today()}`]);
    assert.equal(Number(used), 10); // ровно 10 списано — без двойного/потерянного учёта
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: бюджет символов тоже атомарен (параллели не обходят остаток)', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const results = await Promise.all(
      Array(25).fill(0).map(() => reserveBudget('audio', { calls: 0, chars: 20000 }, { env })), // 100000/20000 → ровно 5
    );
    assert.equal(results.filter((r) => r.result === 'ok').length, 5);
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: токены учитываются отдельно от символов', { skip }, async () => {
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const env2 = { ...env, BUDGET_STORY_TOKENS_PER_DAY: '100' };
    assert.equal((await reserveBudget('story', { calls: 1, chars: 10, tokens: 100 }, { env: env2 })).result, 'ok');
    assert.equal((await reserveBudget('story', { calls: 1, chars: 10, tokens: 1 }, { env: env2 })).result, 'limit'); // токены кончились
    assert.equal((await reserveBudget('story', { calls: 1, chars: 10, tokens: 0 }, { env: env2 })).result, 'ok'); // исчерпание токенов НЕ блокирует операции без токенов
    await cleanup(port);
  }, redisPort);
});

test('настоящий Redis: исполняется именно production Lua (строки совпадают с модулем)', { skip }, async () => {
  assert.ok(RESERVE_LUA.includes('EXISTS') && RESERVE_LUA.includes('INCRBY'));
  assert.ok(SETTLE_LUA.includes('GETDEL') && SETTLE_LUA.includes('DECRBY'));
  await withRealRedis(async (env, port) => {
    await cleanup(port);
    const r = await reserveBudget('audio', { calls: 1, chars: 5 }, { env });
    assert.equal(r.result, 'ok');
    await cleanup(port);
  }, redisPort);
});
