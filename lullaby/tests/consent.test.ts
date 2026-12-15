import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConsent, saveConsent, shouldLoadAnalytics, CONSENT_KEY } from '../lib/consent';

const store = (initial?: string) => {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(CONSENT_KEY, initial);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

test('аналитика НЕ загружается по умолчанию (нет выбора)', () => {
  assert.equal(readConsent(store()), null);
  assert.equal(shouldLoadAnalytics(null), false);
});

test('принято → загружается; отклонено → нет', () => {
  assert.equal(shouldLoadAnalytics('accepted'), true);
  assert.equal(shouldLoadAnalytics('declined'), false);
});

test('сохранение и повторное чтение выбора', () => {
  const s = store();
  saveConsent(s, 'declined');
  assert.equal(readConsent(s), 'declined');
  saveConsent(s, 'accepted');
  assert.equal(readConsent(s), 'accepted');
});

test('мусор в хранилище отбрасывается (считается как «нет выбора»)', () => {
  assert.equal(readConsent(store('garbage')), null);
  assert.equal(readConsent(store('{"choice":"yes-please"}')), null);
  assert.equal(readConsent(store('{"choice":1}')), null);
});
