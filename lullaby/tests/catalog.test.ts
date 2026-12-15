import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCatalog, matchFilter, type CatalogItemLike } from '../lib/catalog';
import type { Topic } from '../lib/types';

const items: CatalogItemLike[] = [
  { id: 'a', topic: 'kind', age: '2-3' },
  { id: 'b', topic: 'kind', age: '4-5' },
  { id: 'c', topic: 'sleep', age: '2-3' },
  { id: 'd', topic: 'dark' },              // без возраста
  { id: 'e', topic: 'friends' },           // без возраста
];

test('фильтр «Все возраста» показывает всё', () => {
  const r = filterCatalog(items, 'all', 'all');
  assert.equal(r.main.length, 5);
  assert.equal(r.unknownAge.length, 0);
});

test('конкретный возраст: только точные совпадения, без возраста — отдельная группа', () => {
  const r = filterCatalog(items, 'all', '2-3');
  assert.deepEqual(r.main.map((i) => i.id), ['a', 'c']);
  assert.deepEqual(r.unknownAge.map((i) => i.id), ['d', 'e']);
});

test('записи без возраста НЕ показываются как подходящие под выбранный возраст', () => {
  const r = filterCatalog(items, 'all', '4-5');
  assert.ok(!r.main.some((i) => !i.age));
  assert.ok(r.unknownAge.every((i) => !i.age));
});

test('сочинение фильтров: тема + возраст', () => {
  const r = filterCatalog(items, 'kind', '2-3');
  assert.deepEqual(r.main.map((i) => i.id), ['a']);
  assert.equal(r.unknownAge.length, 0);
});

test('пустой каталог', () => {
  const r = filterCatalog([], 'all', '6-8');
  assert.deepEqual(r, { main: [], unknownAge: [] });
});

test('matchFilter: темы и настроения', () => {
  assert.equal(matchFilter('kind', 'all'), true);
  assert.equal(matchFilter('kind', 'kind'), true);
  assert.equal(matchFilter('sleep', 'kind'), false);
  assert.equal(matchFilter('dark', 'mood:brave'), true);
  assert.equal(matchFilter('habits', 'mood:bedtime'), true);
  assert.equal(matchFilter('doctor', 'mood:animals'), true); // «О животных» — все серии про зверят
  assert.equal(matchFilter('tidiness' as Topic, 'mood:special'), false);
});
