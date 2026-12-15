import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { reserveBudget, releaseBudget, resetBudgetMemory, budgetMode, budgetLimits } from '../lib/budget';

const DEV_ENV = { NODE_ENV: 'test' };
const PROD_ENV = { NODE_ENV: 'production', VERCEL_ENV: 'production' };
const PROD_ENV_REDIS = { ...PROD_ENV, KV_REST_API_URL: 'https://redis.example', KV_REST_API_TOKEN: 'tok' };

beforeEach(() => resetBudgetMemory());

test('резерв в пределах бюджета → ok, исчерпание → limit', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CHARS_PER_DAY: '1000', BUDGET_TTS_CALLS_PER_DAY: '10' };
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 600 }, { env }), 'ok');
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 600 }, { env }), 'limit');
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 300 }, { env }), 'ok');
});

test('учитываются ОБА бюджета: символы и количество внешних вызовов', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CHARS_PER_DAY: '100000', BUDGET_TTS_CALLS_PER_DAY: '2' };
  assert.equal(await reserveBudget('audio', { calls: 2, chars: 100 }, { env }), 'ok');
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 10 }, { env }), 'limit'); // вызовов больше нет
});

test('параллельные резервы не обходят бюджет (последняя единица — только одному)', async () => {
  const env = { ...DEV_ENV, BUDGET_STORY_CALLS_PER_DAY: '2', BUDGET_STORY_CHARS_PER_DAY: '100000' };
  const results = await Promise.all(Array(5).fill(0).map(() => reserveBudget('story', { calls: 1, chars: 10 }, { env })));
  assert.equal(results.filter((r) => r === 'ok').length, 2);
  assert.equal(results.filter((r) => r === 'limit').length, 3);
});

test('частичное освобождение: неиспользованный резерв возвращается', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CALLS_PER_DAY: '3', BUDGET_TTS_CHARS_PER_DAY: '100000' };
  assert.equal(await reserveBudget('audio', { calls: 3, chars: 100 }, { env }), 'ok');
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 10 }, { env }), 'limit');
  await releaseBudget('audio', { calls: 2, chars: 60 }, { env });
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 10 }, { env }), 'ok');
});

test('production без Redis: бюджет блокируется (fail-closed)', async () => {
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 10 }, { env: PROD_ENV }), 'unavailable');
  assert.equal(budgetMode(PROD_ENV), 'fail');
});

test('production + Redis: атомарный EVAL с двумя ключами, отказ при результате -1', async () => {
  const bodies: string[][] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ result: -1 }) };
  }) as unknown as typeof fetch;
  assert.equal(await reserveBudget('audio', { calls: 2, chars: 500 }, { env: PROD_ENV_REDIS, fetchImpl }), 'limit');
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0][0], 'EVAL');
  assert.equal(bodies[0][2], '2'); // два ключа — атомарная проверка обоих бюджетов
});

test('Redis упал во время резерва → unavailable (не ok)', async () => {
  const fetchImpl = (async () => { throw new Error('boom'); }) as unknown as typeof fetch;
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 10 }, { env: PROD_ENV_REDIS, fetchImpl }), 'unavailable');
});

test('лимиты читаются из конфигурации сервера, мусор игнорируется', () => {
  const lim = budgetLimits({ BUDGET_TTS_CHARS_PER_DAY: '12345', BUDGET_TTS_CALLS_PER_DAY: '-5' });
  assert.equal(lim.audio.chars, 12345);
  assert.equal(lim.audio.calls, 200); // дефолт
});

test('отменённая/некорректная заявка не проходит', async () => {
  assert.equal(await reserveBudget('audio', { calls: -1, chars: 10 }, { env: DEV_ENV }), 'limit');
  assert.equal(await reserveBudget('audio', { calls: 1, chars: 999999 }, { env: DEV_ENV }), 'limit');
});
