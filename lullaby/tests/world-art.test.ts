// tests/world-art.test.ts — регрессия обложек миров.
// Дефект предпросмотра: в каталоге 8 миров приключений, а файлов обложек было
// только 6 — «Луг светлячков» (meadow) и «Зимний дворец» (winter) давали битую
// картинку в карточках библиотеки (20 из 78 сказок), в плеере и на главной.
// Тест гарантирует: у каждого мира есть файл обложки, а неизвестный мир
// получает заглушку, а не ссылку в никуда.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { adventures } from '../lib/types';
import { worldCover, worldCoverIds, FALLBACK_COVER } from '../lib/world-art';

const ROOT = path.join(__dirname, '..', '..');
const pub = (rel: string) => path.join(ROOT, 'public', rel);

test('обложка есть у каждого мира из каталога приключений', () => {
  for (const a of adventures) {
    const file = pub(path.join('worlds', `${a.id}.jpg`));
    assert.ok(existsSync(file), `нет файла обложки: public/worlds/${a.id}.jpg`);
    assert.ok(statSync(file).size > 10_000, `обложка подозрительно мала: ${a.id}`);
  }
  assert.equal(worldCoverIds.length, adventures.length, 'список обложек и каталог миров разошлись');
});

test('обложка-заглушка и обложки серий существуют', () => {
  assert.ok(existsSync(pub('moon-garden.jpg')), 'нет public/moon-garden.jpg');
  assert.ok(existsSync(pub('family-shelf.jpg')), 'нет public/family-shelf.jpg');
  for (const s of ['bear', 'bunny', 'fox', 'hedgehog', 'owl']) {
    assert.ok(existsSync(pub(path.join('series', `${s}.jpg`))), `нет public/series/${s}.jpg`);
  }
});

test('worldCover возвращает существующий путь, а для неизвестного мира — заглушку', () => {
  for (const a of adventures) {
    const url = worldCover(a.id);
    assert.equal(url, `/worlds/${a.id}.jpg`);
    assert.ok(existsSync(pub(url.replace(/^\//, ''))), `worldCover(${a.id}) указывает на отсутствующий файл`);
  }
  for (const bad of [undefined, null, '', 'moon', '../secrets', 'FOREST']) {
    assert.equal(worldCover(bad as string | undefined), FALLBACK_COVER, `неизвестный мир ${String(bad)} должен давать заглушку`);
  }
});

test('готовые сказки библиотеки ссылаются только на существующие обложки', () => {
  const more = JSON.parse(readFileSync(path.join(ROOT, 'lib', 'library-more.json'), 'utf8')) as { id: string; world: string }[];
  assert.ok(more.length > 0);
  for (const item of more) {
    const url = worldCover(item.world);
    assert.ok(existsSync(pub(url.replace(/^\//, ''))), `${item.id}: обложка ${url} не найдена`);
  }
});
