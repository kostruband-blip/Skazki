import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProgress, saveProgress, clearProgress } from '../lib/storage';

// Фаза 5: позиция прослушивания хранится локально (не покидает браузер).
// storage параметризован — тесты не требуют браузера и не трогают реальные данные.
function mockStore(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

test('Фаза 5: позиция сохраняется (только >5с) и читается по id сказки', () => {
  const store = mockStore();
  saveProgress('story-1', 120, store);
  assert.equal(readProgress('story-1', store), 120);
  assert.equal(readProgress('story-2', store), 0);
  // ≤5 секунд — не сохраняется (случайный клик), удаляет прежнюю
  saveProgress('story-1', 3, store);
  assert.equal(readProgress('story-1', store), 0);
});

test('Фаза 5: clearProgress удаляет позицию — «сначала» и «дослушал»', () => {
  const store = mockStore();
  saveProgress('story-1', 60, store);
  clearProgress('story-1', store);
  assert.equal(readProgress('story-1', store), 0);
});

test('Фаза 5: не более 30 позиций (ограничение хранилища)', () => {
  const store = mockStore();
  for (let i = 0; i < 35; i++) saveProgress(`story-${i}`, 10 + i, store);
  assert.equal(Object.keys(JSON.parse(store.data['lullaby.progress.v1'])).length, 30);
  assert.equal(readProgress('story-34', store), 44);
  assert.equal(readProgress('story-0', store), 0);
});

test('Фаза 5: повреждённые данные не ломают чтение', () => {
  const broken = mockStore({ 'lullaby.progress.v1': '{сломано' });
  assert.equal(readProgress('story-1', broken), 0);
  const negative = mockStore({ 'lullaby.progress.v1': JSON.stringify({ 'story-1': -5, 'story-2': 'x' }) });
  assert.equal(readProgress('story-1', negative), 0);
  assert.equal(readProgress('story-2', negative), 0);
});

// Фаза 6: избранное и недавние (локально, без браузера)
import { readFavorites, toggleFavorite, readRecent, touchRecent } from '../lib/storage';

test('Фаза 6: избранное — добавление/удаление переключением', () => {
  const store = mockStore();
  assert.deepEqual(toggleFavorite('s1', store), ['s1']);
  assert.deepEqual(toggleFavorite('s2', store), ['s2', 's1']);
  assert.deepEqual(toggleFavorite('s1', store), ['s2']);
  assert.deepEqual(readFavorites(store), ['s2']);
});

test('Фаза 6: недавние — порядок возврата, уникальность, лимит 20', () => {
  const store = mockStore();
  touchRecent('s1', store); touchRecent('s2', store); touchRecent('s1', store);
  assert.deepEqual(readRecent(store), ['s1', 's2']);
  for (let i = 0; i < 25; i++) touchRecent(`x${i}`, store);
  assert.equal(readRecent(store).length, 20);
});
