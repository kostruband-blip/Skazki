// ЭТАП 6 (аудио/UX): чистые помощники облачной библиотеки.
// Требования: выбор аудио по языку, честная позиция возобновления, скорость TTS
// соответствует финальным параметрам голоса, sync-маппинг без потерь полей и
// идемпотентный client_id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTime,
  ttsSpeedFor,
  pickAudioAsset,
  resumeOffset,
  toSyncImportPayload,
  type AudioAssetBrief,
} from '../lib/cloud-library';
import type { Story } from '../lib/types';

const asset = (over: Partial<AudioAssetBrief> = {}): AudioAssetBrief => ({
  id: 'a1',
  voice: 'nova',
  language: 'ru',
  speed: 0.85,
  duration: 120,
  format: 'mp3',
  file_size: 1000,
  checksum: 'x'.repeat(64),
  ...over,
});

const story = (over: Partial<Story> = {}): Story => ({
  id: 'local-1',
  title: 'Лунная тропа',
  text: 'Жил-был мальчик…',
  topic: 'sleep',
  profile: { name: 'Соня', age: '4-5', companion: 'мишка', hero: 'boy' },
  createdAt: '2026-12-10T20:00:00.000Z',
  demo: false,
  language: 'ru',
  world: 'forest',
  ...over,
});

test('formatTime: минуты:секунды, некорректные значения → 0:00', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(59.9), '0:59');
  assert.equal(formatTime(75), '1:15');
  assert.equal(formatTime(600), '10:00');
  assert.equal(formatTime(-3), '0:00');
  assert.equal(formatTime(Number.NaN), '0:00');
});

test('ttsSpeedFor: финальные параметры голоса — en 0.68, ru/uk 0.85 (регрессия)', () => {
  assert.equal(ttsSpeedFor('en'), 0.68);
  assert.equal(ttsSpeedFor('ru'), 0.85);
  assert.equal(ttsSpeedFor('uk'), 0.85);
});

test('pickAudioAsset: предпочтение языку сказки; иначе первая; пустой список → null', () => {
  const ru = asset({ id: 'ru-1', language: 'ru' });
  const en = asset({ id: 'en-1', language: 'en' });
  assert.equal(pickAudioAsset([ru, en], 'en')?.id, 'en-1');
  assert.equal(pickAudioAsset([ru, en], 'uk')?.id, 'ru-1');
  assert.equal(pickAudioAsset([], 'ru'), null);
  assert.equal(pickAudioAsset(null, 'ru'), null);
  assert.equal(pickAudioAsset(undefined, 'ru'), null);
});

test('resumeOffset: прогресс > 5 сек сохраняется, иначе старт с начала', () => {
  assert.equal(resumeOffset(300), 300);
  assert.equal(resumeOffset(5.5), 5.5);
  assert.equal(resumeOffset(5), 0);
  assert.equal(resumeOffset(0), 0);
  assert.equal(resumeOffset(-10), 0);
  assert.equal(resumeOffset(Number.NaN), 0);
});

test('toSyncImportPayload: все поля сказки маппятся; client_id = локальный id', () => {
  const p = toSyncImportPayload(story());
  assert.equal(p.stories.length, 1);
  const s = p.stories[0];
  assert.equal(s.client_id, 'local-1');
  assert.equal(s.title, 'Лунная тропа');
  assert.equal(s.text, 'Жил-был мальчик…');
  assert.equal(s.language, 'ru');
  assert.equal(s.age_group, '4-5');
  assert.equal(s.topic, 'sleep');
  assert.equal(s.hero, 'boy');
  assert.equal(s.world, 'forest');
  assert.equal(s.created_at, '2026-12-10T20:00:00.000Z');
  assert.equal(p.positions, undefined);
});

test('toSyncImportPayload: позиция добавляется только при валидном значении', () => {
  const withPos = toSyncImportPayload(story(), 123, true);
  assert.deepEqual(withPos.positions, [{ client_id: 'local-1', position_sec: 123, finished: true }]);
  const noPos = toSyncImportPayload(story(), Number.NaN);
  assert.equal(noPos.positions, undefined);
  const zero = toSyncImportPayload(story(), 0);
  assert.deepEqual(zero.positions, [{ client_id: 'local-1', position_sec: 0, finished: false }]);
});

test('toSyncImportPayload: необязательные поля → null, язык по умолчанию ru', () => {
  const minimal = story({
    profile: { name: '', age: '2-3', companion: '' },
    language: undefined,
    world: undefined,
    createdAt: '',
    topic: 'custom',
  });
  const s = toSyncImportPayload(minimal).stories[0];
  assert.equal(s.language, 'ru');
  assert.equal(s.hero, null);
  assert.equal(s.world, null);
  assert.equal(s.created_at, null);
  assert.equal(s.age_group, '2-3');
});
