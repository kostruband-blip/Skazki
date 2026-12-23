// tests/demo-story.test.ts — сказка без нейросети (когда OPENAI_API_KEY не подключён).
//
// Дефект, который закрываем: раньше на все случаи была ОДНА универсальная история —
// она не учитывала выбранную тему, друга и возраст, а интерфейс честно писал, что это
// «готовая универсальная история». Теперь текст собирается из наших фрагментов по
// параметрам семьи. Тесты проверяют, что параметры действительно влияют на текст,
// что все три языка полноценные и что в русском тексте нет слов-ловушек без ударения.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { demoStory } from '../lib/demo';
import { topics, heroes, friends, type Age, type Profile, type Topic } from '../lib/types';
import type { Language } from '../lib/i18n';

const AC = '́';
const LANGS: Language[] = ['ru', 'uk', 'en'];
const profile = (extra: Partial<Profile> = {}): Profile => ({ name: 'саша', age: '4-5', companion: 'мишка', ...extra });

test('DEMO STORY: каждая тема каталога даёт свою сказку на каждом языке', () => {
  const seen = new Map<string, Set<string>>();
  for (const lang of LANGS) {
    seen.set(lang, new Set());
    for (const t of topics) {
      const s = demoStory(profile({ hero: 'bear' }), t.id as Topic, '', lang);
      assert.ok(s.title.length > 3, `пустой заголовок: ${t.id}/${lang}`);
      assert.ok(s.text.length > 200, `короткий текст: ${t.id}/${lang}`);
      seen.get(lang)!.add(s.text);
    }
    assert.equal(seen.get(lang)!.size, topics.length, `темы дают одинаковый текст (${lang})`);
  }
});

test('DEMO STORY: тема действительно звучит в тексте (а не одна история на всё)', () => {
  const dark = demoStory(profile(), 'dark', '', 'ru');
  const doctor = demoStory(profile(), 'doctor', '', 'ru');
  const habits = demoStory(profile(), 'habits', '', 'ru');
  assert.match(dark.text, /темно/, 'тема про страх темноты');
  assert.match(doctor.text, /врач|доктор/, 'тема про врача');
  assert.match(habits.text, /щёточ|игрушк/, 'тема про привычки');
  assert.notEqual(dark.text, doctor.text);
  assert.notEqual(doctor.text, habits.text);
});

test('DEMO STORY: возраст влияет на текст — малышам короче, старшим развёрнутее', () => {
  const len = (age: Age) => demoStory(profile({ age }), 'kind', '', 'ru').text.length;
  const small = len('2-3'), mid = len('4-5'), big = len('6-8');
  assert.ok(small < mid, `2–3 должно быть короче 4–5: ${small} vs ${mid}`);
  assert.ok(mid < big, `4–5 должно быть короче 6–8: ${mid} vs ${big}`);
  const tiny = demoStory(profile({ age: '2-3' }), 'kind', '', 'ru');
  assert.match(tiny.text, /тихий-тихий/, 'малышам — простые повторы');
});

test('DEMO STORY: сказочный друг из каталога попадает в сказку, и род согласован', () => {
  const owl = demoStory(profile({ friend: 'owl' }), 'kind', '', 'ru');
  assert.match(owl.text, /совушка, которая/, 'совушка — женский род');
  const fox = demoStory(profile({ friend: 'fox' }), 'kind', '', 'ru');
  assert.match(fox.text, /лисёнок, который/, 'лисёнок — мужской род');
  const turtle = demoStory(profile({ friend: 'turtle' }), 'kind', '', 'ru');
  assert.match(turtle.text, /черепашка, которая/, 'черепашка — женский род');
  // без выбранного друга — любимая игрушка, и конструкция без «который/которая»
  const toy = demoStory(profile({ companion: 'кукла' }), 'kind', '', 'ru');
  assert.match(toy.text, /верный друг — кукла\./, toy.text.slice(0, 160));
  assert.ok(!/кукла, котор/.test(toy.text), 'род игрушки не угадывается — нет «кукла, которая»');
});

test('DEMO STORY: имя ребёнка используется и пишется с заглавной буквы на всех языках', () => {
  for (const lang of LANGS) {
    const s = demoStory(profile({ name: 'оля', hero: 'girl' }), 'kind', '', lang);
    assert.ok(/[Оо]ля/.test(s.text), `имя в тексте (${lang})`);
    assert.ok(s.title.includes('Оля') || s.title.includes('оля'), `имя в заголовке (${lang})`);
  }
  const ru = demoStory(profile({ name: 'оля', hero: 'girl' }), 'kind', '', 'ru');
  assert.ok(ru.text.includes('по имени Оля'), ru.text.slice(0, 80));
  const en = demoStory(profile({ name: 'оля', hero: 'girl' }), 'kind', '', 'en');
  assert.ok(en.text.includes('Оля'), en.text.slice(0, 80));
});

test('DEMO STORY: продолжение вчерашней истории вплетается в сказку', () => {
  const cont = demoStory(profile(), 'kind', 'вчера мы были в лесу', 'ru');
  const fresh = demoStory(profile(), 'kind', '', 'ru');
  assert.notEqual(cont.text, fresh.text);
  assert.match(cont.text, /Вчерашнее приключение уже началось/);
  assert.ok(!fresh.text.includes('Вчерашнее приключение'), 'без продолжения строки нет');
});

test('DEMO STORY: все герои и все друзья каталога дают связный текст на трёх языках', () => {
  for (const h of heroes) for (const lang of LANGS) {
    const s = demoStory(profile({ hero: h.id }), 'kind', '', lang);
    assert.ok(s.text.includes(profile().name.charAt(0).toUpperCase() + 'аша'), `имя потерялось: ${h.id}/${lang}`);
    assert.ok(!s.text.includes('undefined') && !s.text.includes('[object'), `мусор в тексте: ${h.id}/${lang}`);
  }
  for (const f of friends) for (const lang of LANGS) {
    const s = demoStory(profile({ friend: f.id }), 'kind', '', lang);
    assert.ok(!s.text.includes('undefined'), `мусор в тексте: ${f.id}/${lang}`);
    assert.ok(s.text.split('\n\n').length >= 4, `мало абзацев: ${f.id}/${lang}`);
  }
});

test('STRESS: в русском тексте сказки нет слов-ловушек без ударения', () => {
  // голос браузера читает «ста-лА», «с-елА», «замОк», «пОняли», «нАчали» — поэтому
  // такие слова обязаны идти с акутом; обычные «ждала/спала» не трогаем.
  const risky = [/(^|[^а-яёА-ЯЁ])стала/, /(^|[^а-яёА-ЯЁ])стало/, /(^|[^а-яёА-ЯЁ])села/, /присела/, /замок/, /поняли/, /начали/];
  for (const t of topics) for (const age of ['2-3', '4-5', '6-8'] as Age[]) for (const hero of heroes) {
    const s = demoStory(profile({ age, hero: hero.id }), t.id as Topic, 'вчера', 'ru');
    for (const r of risky) {
      assert.ok(!r.test(s.text), `слово-ловушка без ударения (${r}) в теме ${t.id}, возраст ${age}, герой ${hero.id}:\n${s.text}`);
    }
  }
  const all = topics.map((t) => demoStory(profile(), t.id as Topic, '', 'ru').text).join('\n');
  assert.ok(new RegExp(`[Сс]та${AC}ло`).test(all), 'акут в «ста́ло/Ста́ло» проставлен');
  assert.ok(new RegExp(`[Сс]та${AC}ла`).test(all), 'акут в «ста́ла» проставлен');
});

test('UI: родитель не видит внутреннее слово «OpenAI» в сообщениях о сказке', () => {
  const app = readFileSync(path.join(__dirname, '..', '..', 'components', 'App.tsx'), 'utf8');
  for (const phrase of ['после подключения OpenAI', 'При использовании OpenAI']) {
    assert.ok(!app.includes(phrase), `в интерфейсе осталась внутренняя фраза: ${phrase}`);
  }
  assert.ok(app.includes('Нейросеть для новых сказок пока не подключена.'), 'честное объяснение на месте');
});
