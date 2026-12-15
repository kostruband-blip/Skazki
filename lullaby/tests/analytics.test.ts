// ЭТАП 9: валидация продуктовой аналитики. Приватность конструктивно:
// принимаются только коды каталога; идентификаторы/свободный текст не проходят;
// размер пакета ограничен.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAnalyticsInput,
  validateAnalyticsBatch,
  ANALYTICS_EVENTS,
} from '../server/analytics/service';

test('validateAnalyticsInput: корректные события каталога проходят; lang/topic опциональны', () => {
  for (const event of ANALYTICS_EVENTS) {
    const r = validateAnalyticsInput({ event });
    assert.ok(r.ok, `событие ${event} должно приниматься`);
    assert.equal(r.ok && r.value.lang, null);
    assert.equal(r.ok && r.value.topic, null);
  }
  const full = validateAnalyticsInput({ event: 'story_saved_cloud', lang: 'uk', topic: 'sleep' });
  assert.ok(full.ok);
  assert.equal(full.ok && full.value.lang, 'uk');
  assert.equal(full.ok && full.value.topic, 'sleep');
});

test('validateAnalyticsInput: неизвестные событие/язык/тема → ошибка', () => {
  assert.equal(validateAnalyticsInput({ event: 'page_view' }).ok, false);
  assert.equal(validateAnalyticsInput({ event: '' }).ok, false);
  assert.equal(validateAnalyticsInput({ event: 'audio_played', lang: 'de' }).ok, false);
  assert.equal(validateAnalyticsInput({ event: 'audio_played', topic: 'custom-text' }).ok, false);
  assert.equal(validateAnalyticsInput(null).ok, false);
  assert.equal(validateAnalyticsInput('audio_played').ok, false);
});

test('validateAnalyticsInput: идентификаторы и свободный текст игнорируются (не сохраняются)', () => {
  const r = validateAnalyticsInput({
    event: 'audio_played',
    lang: 'ru',
    family_id: '11111111-2222-3333-4444-555555555555',
    child_name: 'Соня',
    email: 'x@y.z',
    text: 'свободный текст',
  });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.value, { event: 'audio_played', lang: 'ru', topic: null });
});

test('validateAnalyticsBatch: пустой/неправильный тип → ошибка; лимит 20; одна ошибка валит пакет', () => {
  assert.equal(validateAnalyticsBatch([]).ok, false);
  assert.equal(validateAnalyticsBatch({}).ok, false);
  const okBatch = validateAnalyticsBatch([{ event: 'checkout_started' }, { event: 'premium_cta', lang: 'en' }]);
  assert.ok(okBatch.ok);
  assert.equal(okBatch.ok && okBatch.values.length, 2);
  const big = validateAnalyticsBatch(Array.from({ length: 21 }, () => ({ event: 'premium_cta' })));
  assert.equal(big.ok, false);
  const mixed = validateAnalyticsBatch([{ event: 'premium_cta' }, { event: 'evil' }]);
  assert.equal(mixed.ok, false);
});
