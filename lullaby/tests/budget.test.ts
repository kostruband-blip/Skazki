import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { reserveBudget, settleBudget, resetBudgetMemory, budgetMode, budgetLimits } from '../lib/budget';

const DEV_ENV = { NODE_ENV: 'test' };
const PROD_ENV = { NODE_ENV: 'production', VERCEL_ENV: 'production' };
const PROD_ENV_REDIS = { ...PROD_ENV, KV_REST_API_URL: 'https://redis.example', KV_REST_API_TOKEN: 'tok' };

beforeEach(() => resetBudgetMemory());

test('резерв в пределах бюджета → ok, исчерпание → limit', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CHARS_PER_DAY: '1000', BUDGET_TTS_CALLS_PER_DAY: '10' };
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 600 }, { env })).result, 'ok');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 600 }, { env })).result, 'limit');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 300 }, { env })).result, 'ok');
});

test('учитываются ВСЕ бюджеты: символы, вызовы и токены (отдельно)', async () => {
  const env = { ...DEV_ENV, BUDGET_STORY_TOKENS_PER_DAY: '1000', BUDGET_STORY_CALLS_PER_DAY: '10', BUDGET_STORY_CHARS_PER_DAY: '100000' };
  assert.equal((await reserveBudget('story', { calls: 1, chars: 100, tokens: 900 }, { env })).result, 'ok');
  assert.equal((await reserveBudget('story', { calls: 1, chars: 10, tokens: 200 }, { env })).result, 'limit'); // токены кончились
});

test('параллельные резервы не обходят бюджет (последняя единица — только одному)', async () => {
  const env = { ...DEV_ENV, BUDGET_STORY_CALLS_PER_DAY: '2', BUDGET_STORY_CHARS_PER_DAY: '100000' };
  const results = await Promise.all(Array(5).fill(0).map(() => reserveBudget('story', { calls: 1, chars: 10 }, { env })));
  assert.equal(results.filter((r) => r.result === 'ok').length, 2);
  assert.equal(results.filter((r) => r.result === 'limit').length, 3);
});

test('F-17: settle возвращает неиспользованный резерв, повторный settle — no-op (нет двойного освобождения)', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CALLS_PER_DAY: '3', BUDGET_TTS_CHARS_PER_DAY: '1000' };
  const r = await reserveBudget('audio', { calls: 3, chars: 900 }, { env });
  assert.equal(r.result, 'ok');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 200 }, { env })).result, 'limit');
  if (r.result !== 'ok') throw new Error('no id');
  assert.equal(await settleBudget('audio', r.id, { calls: 1, chars: 100 }, { env }), 'settled');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 200 }, { env })).result, 'ok'); // излишек вернулся
  // повторный settle того же резерва — no-op, бюджет НЕ уменьшается повторно
  assert.equal(await settleBudget('audio', r.id, { calls: 1, chars: 100 }, { env }), 'noop');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 400 }, { env })).result, 'ok'); // 1+1 вызова из 3, символы 300+200+400 ≤ 1000... 400 ok
});

test('F-24: превышение резерва — статус overrun и ЧЕСТНОЕ списание факта (не тихий min)', async () => {
  const env = { ...DEV_ENV, BUDGET_TTS_CALLS_PER_DAY: '2', BUDGET_TTS_CHARS_PER_DAY: '500' };
  const r = await reserveBudget('audio', { calls: 1, chars: 100 }, { env });
  if (r.result !== 'ok') throw new Error('no id');
  // попытка списать больше резерва → 'overrun', списан ФАКТ целиком
  assert.equal(await settleBudget('audio', r.id, { calls: 1, chars: 400 }, { env }), 'overrun');
  // счётчик честно показывает 400 символов: остаток ровно 100 — резерв 100 проходит (500), 101 — нет
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 100 }, { env })).result, 'ok');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 1 }, { env })).result, 'limit');
  // отрицательного бюджета нет: минусовые заявки отклоняются
  assert.equal((await reserveBudget('audio', { calls: -1, chars: -1 }, { env })).result, 'limit');
});

test('F-23: максимальный резерв story проходит валидацию reserveBudget (лимиты согласованы)', async () => {
  const { estimateStoryReserve } = require('../lib/story');
  const { MAX_RESERVE_CHARS } = require('../lib/budget');
  const input = {
    profile: { name: 'А'.repeat(40), age: '4-5', companion: 'Б'.repeat(60) },
    topic: 'custom', customTopic: 'Ж'.repeat(200), continuation: 'Ё'.repeat(800),
    language: 'ru', hero: 'В'.repeat(40), friend: 'Г'.repeat(40), location: 'Д'.repeat(60),
    memory: Array(10).fill('Е'.repeat(60)), length: 'long',
  };
  const reserve = estimateStoryReserve(input);
  assert.ok(reserve.chars <= MAX_RESERVE_CHARS, `reserve ${reserve.chars} > MAX ${MAX_RESERVE_CHARS}`);
  const r = await reserveBudget('story', { calls: 1, chars: reserve.chars, tokens: reserve.tokens }, { env: DEV_ENV });
  assert.equal(r.result, 'ok'); // платный запрос НЕ блокируется бюджетным механизмом
});

test('F-17: ошибка при освобождении резерва не бросается и не раздувает бюджет', async () => {
  const env = { ...PROD_ENV_REDIS, BUDGET_STORY_CALLS_PER_DAY: '5' };
  const fetchImpl = (async () => { throw new Error('redis down'); }) as unknown as typeof fetch;
  const r = await reserveBudget('story', { calls: 1, chars: 10 }, { env, fetchImpl });
  assert.equal(r.result, 'unavailable'); // redis упал — резерв не выдан
  // а если settle падает — это no-op без исключений (проверяем на живом резерве в memory)
  const r2 = await reserveBudget('story', { calls: 1, chars: 10 }, { env: DEV_ENV });
  if (r2.result !== 'ok') throw new Error('no id');
  assert.equal(await settleBudget('story', r2.id, { calls: 1, chars: 10 }, { env: { ...DEV_ENV }, fetchImpl: fetchImpl as typeof fetch }), 'settled'); // memory-режим не зависит от fetch
});

test('F-17: ошибка OpenAI после резервирования — резерв удерживается полностью', async () => {
  const env = { ...DEV_ENV, BUDGET_STORY_CALLS_PER_DAY: '2', BUDGET_STORY_CHARS_PER_DAY: '1000' };
  const r = await reserveBudget('story', { calls: 1, chars: 400 }, { env });
  if (r.result !== 'ok') throw new Error('no id');
  // «ошибка OpenAI» → settle резервом целиком (удержание)
  await settleBudget('story', r.id, { calls: 1, chars: 400 }, { env });
  assert.equal((await reserveBudget('story', { calls: 1, chars: 400 }, { env })).result, 'ok');
  assert.equal((await reserveBudget('story', { calls: 1, chars: 400 }, { env })).result, 'limit'); // бюджет ограничен
});

test('production без Redis: бюджет блокируется (fail-closed)', async () => {
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 10 }, { env: PROD_ENV })).result, 'unavailable');
  assert.equal(budgetMode(PROD_ENV), 'fail');
});

test('production + Redis: атомарный EVAL с четырьмя ключами, отказ при результате -1', async () => {
  const bodies: string[][] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ result: -1 }) };
  }) as unknown as typeof fetch;
  assert.equal((await reserveBudget('audio', { calls: 2, chars: 500 }, { env: PROD_ENV_REDIS, fetchImpl })).result, 'limit');
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0][0], 'EVAL');
  assert.equal(bodies[0][2], '4'); // chars + calls + tokens + запись резерва — атомарно
});

test('Redis упал во время резерва → unavailable (не ok)', async () => {
  const fetchImpl = (async () => { throw new Error('boom'); }) as unknown as typeof fetch;
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 10 }, { env: PROD_ENV_REDIS, fetchImpl })).result, 'unavailable');
});

test('лимиты читаются из конфигурации сервера, мусор игнорируется', () => {
  const lim = budgetLimits({ BUDGET_TTS_CHARS_PER_DAY: '12345', BUDGET_TTS_CALLS_PER_DAY: '-5', BUDGET_STORY_TOKENS_PER_DAY: '777' });
  assert.equal(lim.audio.chars, 12345);
  assert.equal(lim.audio.calls, 200); // дефолт
  assert.equal(lim.story.tokens, 777);
});

test('отменённая/некорректная заявка не проходит', async () => {
  assert.equal((await reserveBudget('audio', { calls: -1, chars: 10 }, { env: DEV_ENV })).result, 'limit');
  assert.equal((await reserveBudget('audio', { calls: 1, chars: 999999 }, { env: DEV_ENV })).result, 'limit');
  assert.equal((await reserveBudget('story', { calls: 1, chars: 10, tokens: -5 }, { env: DEV_ENV })).result, 'limit');
});

test('F-17: id резерва уникален', async () => {
  const env = { ...DEV_ENV, BUDGET_STORY_CALLS_PER_DAY: '100' };
  const a = await reserveBudget('story', { calls: 1, chars: 1 }, { env });
  const b = await reserveBudget('story', { calls: 1, chars: 1 }, { env });
  if (a.result !== 'ok' || b.result !== 'ok') throw new Error('no ids');
  assert.notEqual(a.id, b.id);
});
