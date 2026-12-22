// tests/demo.test.ts — регрессия демо-текстов (фиксы предпросмотра):
// 1) выбранный герой звучит в демо-сказке (раньше всегда «ребёнок»);
// 2) ударения в озвучиваемых текстах проставлены явно (акут U+0301): «се́ла»,
//    «присе́ла», «за́мок» (дворец) — иначе голос браузера читает «селА», «замОк».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { demoStory } from '../lib/demo';
import type { Profile } from '../lib/types';

const AC = '\u0301';
const ROOT = path.join(__dirname, '..', '..');
const profile = (extra: Partial<Profile> = {}): Profile =>
  ({ name: 'саша', age: '4-5', companion: 'мишка', ...extra });

test('DEMO: выбранный герой звучит в русской демо-сказке', () => {
  const bear = demoStory(profile({ hero: 'bear' }), 'kind', '', 'ru');
  assert.ok(bear.text.includes('жил медвежонок по имени Саша.'), bear.text.slice(0, 90));
  assert.ok(!bear.text.includes('жил ребёнок по имени'), 'фолбэк не подменяет выбранного героя');

  const fox = demoStory(profile({ hero: 'fox' }), 'kind', '', 'ru');
  assert.ok(fox.text.includes('жил лисёнок по имени Саша.'), fox.text.slice(0, 90));

  const bunny = demoStory(profile({ hero: 'bunny' }), 'kind', '', 'ru');
  assert.ok(bunny.text.includes('жил зайчик по имени Саша.'), bunny.text.slice(0, 90));
});

test('DEMO: род глагола по герою (жил/жила)', () => {
  const girl = demoStory(profile({ hero: 'girl' }), 'kind', '', 'ru');
  assert.ok(girl.text.includes('жила девочка по имени Саша.'), girl.text.slice(0, 90));
  const owl = demoStory(profile({ hero: 'owl' }), 'kind', '', 'ru');
  assert.ok(owl.text.includes('жила сова по имени Саша.'), owl.text.slice(0, 90));
});

test('DEMO: без героя — прежний фолбэк «ребёнок» (регрессия)', () => {
  const plain = demoStory(profile(), 'kind', '', 'ru');
  assert.ok(plain.text.includes('жил ребёнок по имени Саша.'), plain.text.slice(0, 90));
});

test('DEMO: герой в uk/en вариантах демо-сказки', () => {
  const uk = demoStory(profile({ hero: 'bear', name: 'Оля' }), 'kind', '', 'uk');
  assert.ok(uk.text.includes('ведмедик на імʼя Оля'), uk.text.slice(0, 90));
  const en = demoStory(profile({ hero: 'bear', name: 'Sasha' }), 'kind', '', 'en');
  assert.ok(en.text.includes('Sasha the little bear cub'), en.text.slice(0, 90));
});

test('STRESS: «се́ла/присе́ла» с ударением в озвучиваемых текстах', () => {
  const app = readFileSync(path.join(ROOT, 'components/App.tsx'), 'utf-8');
  assert.ok(app.includes(`просто се${AC}ла рядом`), 'пример «Слушать пример»: се́ла');
  assert.ok(!app.includes('просто села рядом'), 'безударный вариант удалён');

  const lib = readFileSync(path.join(ROOT, 'lib/library.ts'), 'utf-8');
  assert.ok(lib.includes(`и се${AC}ла рядом`), 'Лисёнок Рыжик, эпизод 1: се́ла');
  assert.ok(lib.includes(`присе${AC}ла рядом`), 'Лисёнок Рыжик, эпизод 4: присе́ла');
  assert.ok(!lib.includes('села рядом') && !lib.includes('присела'), 'безударные варианты удалены');
});

test('STRESS: «за́мок» и словарные формы в library-more (ru)', () => {
  const raw = readFileSync(path.join(ROOT, 'lib/library-more.json'), 'utf-8');
  const data = JSON.parse(raw) as Array<{ text: { ru: string }; title: { ru: string } }>;
  const ruAll = data.map((d) => `${d.title.ru}\n${d.text.ru}`).join('\n');
  assert.ok(!ruAll.includes('Мама села'), '«Мама села» без ударения');
  assert.ok(ruAll.includes(`Мама се${AC}ла`), '«Мама се́ла» с ударением');
  assert.ok(!ruAll.includes('присела'), '«присела» без ударения');
  assert.ok(ruAll.includes(`присе${AC}ла`), '«присе́ла» с ударением');
  assert.ok(!ruAll.includes('замок'), '«замок» (дворец) без ударения');
  assert.ok(ruAll.includes(`за${AC}мок`), '«за́мок» с ударением');
  assert.ok(!ruAll.includes('поняли') && ruAll.includes(`по${AC}няли`), '«по́няли» с ударением');
  assert.ok(!ruAll.includes('начали') && ruAll.includes(`на${AC}чали`), '«на́чали» с ударением');
  assert.ok(!/(^|[^а-яёА-ЯЁ])стала/.test(ruAll), '«стала» (сТала) без ударения');
  assert.ok(ruAll.includes(`ста${AC}ла`), '«ста́ла» с ударением');
  assert.ok(/встала|достала/.test(ruAll), '«встала/достала» не тронуты (там ударение верное');
});
