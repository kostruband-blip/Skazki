import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterCatalog, matchFilter, lengthBucketOf, categoryCounts, popularPicks, type CatalogItemLike } from '../lib/catalog';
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

test('F-01: mood-фильтр', () => {
  assert.equal(matchFilter('sleep', 'mood:bedtime'), true);
  assert.equal(matchFilter('dark', 'mood:bedtime'), false);
  assert.equal(matchFilter('dark', 'mood:animals'), true); // animals: null → все темы
});

// Фаза 3 (§5/§5.2): категории из данных, фильтры мира и длительности

const richItems: CatalogItemLike[] = [
  { id: 'r1', topic: 'dark', age: '2-3', world: 'forest', text: 'а'.repeat(800) },   // short
  { id: 'r2', topic: 'dark', age: '4-5', world: 'space', text: 'б'.repeat(1100) },   // medium
  { id: 'r3', topic: 'kind', age: '2-3', world: 'forest', text: 'в'.repeat(1500) },  // long
  { id: 'r4', topic: 'kind', age: '2-3', world: '', text: 'г'.repeat(1200) },        // без мира, medium
];

test('§5.2: длительность определяется ИЗ ДАННЫХ (длина текста)', () => {
  assert.equal(lengthBucketOf('а'.repeat(800)), 'short');
  assert.equal(lengthBucketOf('а'.repeat(1000)), 'medium');
  assert.equal(lengthBucketOf('а'.repeat(1399)), 'medium');
  assert.equal(lengthBucketOf('а'.repeat(1400)), 'long');
  const r = filterCatalog(richItems, 'all', 'all', 'all', 'long');
  assert.deepEqual(r.main.map((i) => i.id), ['r3']);
});

test('§5.2: фильтр мира (из данных), серийные записи без мира не совпадают', () => {
  const r = filterCatalog(richItems, 'all', 'all', 'forest');
  assert.deepEqual(r.main.map((i) => i.id), ['r1', 'r3']);
  const all = filterCatalog(richItems, 'all', 'all', 'all');
  assert.equal(all.main.length, 4);
});

test('§5: категории каталога СЧИТАЮТСЯ из данных (темы и миры)', () => {
  const c = categoryCounts(richItems);
  assert.deepEqual(c.topics, { dark: 2, kind: 2 });
  assert.deepEqual(c.worlds, { forest: 2, space: 1 }); // '' — не мир
});

test('§4.2: популярные — по одной сказке на тему, детерминированно', () => {
  const p = popularPicks(richItems);
  assert.deepEqual(p.map((i) => i.id), ['r1', 'r3']); // dark, kind — по одному
  assert.equal(popularPicks(richItems, 1).length, 1);
  assert.deepEqual(popularPicks([], 4), []);
});

test('сочинение всех фильтров: тема + возраст + мир + длительность', () => {
  const r = filterCatalog(richItems, 'kind', '2-3', 'forest', 'long');
  assert.deepEqual(r.main.map((i) => i.id), ['r3']);
  const no = filterCatalog(richItems, 'kind', '2-3', 'forest', 'short');
  assert.deepEqual(no.main, []);
});
