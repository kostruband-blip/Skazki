import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseFor, buildRing, cellId, ask } from '../gemini.mjs';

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

test('ask: без ключей — понятная ошибка', async () => {
  await assert.rejects(() => ask('x', { env: {}, sleepImpl: async () => {} }), /GEMINI_API_KEY/);
});
