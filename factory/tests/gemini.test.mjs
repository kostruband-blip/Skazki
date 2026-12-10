import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseFor, buildRing, cellId, ask, padRing, createRingState } from '../gemini.mjs';

const now = 1_700_000_000_000;

test('таблица пауз: все ветки спецификации', () => {
  assert.equal(pauseFor(429, { error: { message: 'quotaLimitValue: 0 exceeded' } }, now).reason, 'limit-zero-24h');
  const day = pauseFor(429, { error: { message: 'PerDay quota exceeded' } }, now);
  assert.equal(day.reason, 'per-day-pacific');
  assert.ok(day.until > now && day.until <= now + 24 * 3600 * 1000, 'per-day — до ближайшей тихоокеанской полуночи');
  const min = pauseFor(429, { error: { message: 'rate limit', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } }, now);
  assert.equal(min.reason, 'minute-retrydelay');
  assert.equal(min.until, now + 37000);
  assert.equal(pauseFor(429, { error: { message: 'rate limit' } }, now).until, now + 60000);
  assert.equal(pauseFor(401, {}, now).reason, 'auth-24h');
  assert.equal(pauseFor(403, {}, now).until, now + 24 * 3600 * 1000);
  assert.equal(pauseFor(404, {}, now).reason, 'not-found-6h');
  assert.equal(pauseFor(503, {}, now).until, now + 2 * 60 * 1000);
  assert.equal(pauseFor(400, {}, now).until, now + 10 * 60 * 1000);
});

test('кольцо: все комбинации модель × ключ, не падает при малом числе', () => {
  const ring = buildRing(['m1', 'm2', 'm3', 'm4'], ['kA', 'kB', 'kB3']);
  assert.equal(ring.length, 12);
  assert.ok(ring.every((c) => c.id === cellId(c.model, c.key)));
  const small = buildRing(['m1'], ['kA']);
  assert.equal(small.length, 1);
});

test('ask: обходит кольцо, ставит паузу после 429 и берёт следующую ячейку', async () => {
  const pauses = new Map();
  const calls = [];
  let n = 0;
  const fetchImpl = async (url) => {
    calls.push(url);
    n++;
    if (n === 1) return { status: 429, json: async () => ({ error: { message: 'PerDay quota exceeded' } }) };
    return { status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] }) };
  };
  const res = await ask('проверка', {
    env: { GEMINI_API_KEY: 'KEY_AAAAABBBBB' },
    fetchImpl, sleepImpl: async () => {}, now: () => now, pauses,
    log: () => {}
  });
  assert.equal(res.value.ok, 1);
  assert.equal(calls.length, 2);
  const paused = [...pauses.values()][0];
  assert.equal(paused.reason, 'per-day-pacific');
});

test('padRing: добирает кольцо до ≥10 ячеек, чередуя', () => {
  const one = padRing(buildRing(['m1'], ['kA']));
  assert.equal(one.length, 10);
  const six = padRing(buildRing(['m1', 'm2', 'm3'], ['kA', 'kB']));
  assert.equal(six.length, 10);
  for (let i = 1; i < six.length; i++) assert.notEqual(six[i].id, six[i - 1].id, 'без одинаковых подряд');
  const big = buildRing(['m1', 'm2', 'm3', 'm4'], ['kA', 'kB', 'kB3']);
  assert.equal(padRing(big).length, 12, 'уже ≥10 — не трогаем');
  assert.equal(padRing([]).length, 0);
});

test('ask: после успеха следующий запрос идёт в ту же ячейку (липкий круг)', async () => {
  const state = createRingState();
  const calls1 = [];
  let n1 = 0;
  const fetch1 = async (url) => {
    calls1.push(url);
    n1++;
    if (n1 <= 2) return { status: 429, json: async () => ({ error: { message: 'PerDay quota exceeded' } }) };
    return { status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] }) };
  };
  const res1 = await ask('первый', {
    env: { GEMINI_API_KEY: 'KEY_AAAAABBBBB' },
    fetchImpl: fetch1, sleepImpl: async () => {}, now: () => now, state, log: () => {}
  });
  assert.equal(res1.value.ok, 1);
  assert.equal(calls1.length, 3, 'две неудачи + успех');
  const winner = calls1[2];

  const calls2 = [];
  const fetch2 = async (url) => {
    calls2.push(url);
    return { status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":2}' }] } }] }) };
  };
  const res2 = await ask('второй', {
    env: { GEMINI_API_KEY: 'KEY_AAAAABBBBB' },
    fetchImpl: fetch2, sleepImpl: async () => {}, now: () => now, state, log: () => {}
  });
  assert.equal(res2.value.ok, 2);
  assert.equal(calls2[0], winner, 'следующее обращение — в доступную ячейку');
  assert.equal(state.cursor, res1.cell);
});

test('ask: без ключей — понятная ошибка', async () => {
  await assert.rejects(() => ask('x', { env: {}, sleepImpl: async () => {} }), /GEMINI_API_KEY/);
});
