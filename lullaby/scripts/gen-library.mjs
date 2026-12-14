#!/usr/bin/env node
/**
 * Генератор готовой библиотеки сказок для lullaby («Сонный шёпот»).
 *
 * План: 3 возраста × 10 тем = 30 ячеек, по 3 сказки в каждой (90),
 * + по одной доп. сказке в девяти ячейках «больших» тем (доброта, дружба,
 * смелость × 3 возраста) и одна дополнительная для 6–8 «любознательность»
 * = 100 сказок.
 *
 * Каждая сказка — JSON {title:{ru,uk,en}, text:{ru,uk,en}} (полные переводы),
 * сохраняется в lullaby/lib/library-more.json (массив, append-only).
 *
 * Запуск: GEMINI_API_KEY=... node lullaby/scripts/gen-library.mjs [сколько]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ask } from '../../factory/gemini.mjs';

const FILE = new URL('../lib/library-more.json', import.meta.url);
const AGES = ['2-3', '4-5', '6-8'];
const TOPICS = [
  { id: 'kindness', name: 'доброта и забота' },
  { id: 'friendship', name: 'дружба' },
  { id: 'courage', name: 'смелость' },
  { id: 'honesty', name: 'честность' },
  { id: 'politeness', name: 'вежливость' },
  { id: 'generosity', name: 'щедрость' },
  { id: 'caring', name: 'забота о близких' },
  { id: 'curiosity', name: 'любознательность' },
  { id: 'patience', name: 'терпение' },
  { id: 'tidiness', name: 'аккуратность' },
];
const AGE_DESC = {
  '2-3': 'очень простой язык, короткие предложения, повторы, 2–3 маленьких события; текст ~1300–1600 символов',
  '4-5': 'тёплые диалоги, 4–5 событий, яркие образы; текст ~2200–2600 символов',
  '6-8': 'небольшое приключение, герой делает выбор, добрый вывод без нравоучений; текст ~3000–3600 символов',
};
const AGE_RU = { '2-3': '2–3 года', '4-5': '4–5 лет', '6-8': '6–8 лет' };

function plan() {
  const slots = [];
  const big = new Set(['kindness', 'friendship', 'courage']);
  for (const age of AGES) for (const t of TOPICS) {
    let count = 3;
    if (big.has(t.id)) count = 4;
    if (age === '6-8' && t.id === 'curiosity') count = 4;
    for (let n = 1; n <= count; n++) slots.push({ id: `m-${age}-${t.id}-${n}`, age, topic: t.id, topicName: t.name });
  }
  return slots; // всего: 27*3 + 9*4 + 1*4 = 81+36+4 = 121? нет: 30 ячеек: 9 по 4, 1 по 4, 20 по 3 = 36+4+60 = 100
}

function promptFor(slot) {
  return [
    'Ты пишешь готовые сказки на ночь для детского проекта «Сонный шёпот».',
    'Стиль: тёплый и бережный, без страшного, без суеты; короткие предложения;',
    'светлый спокойный финал — ребёнок засыпает с чувством безопасности.',
    `Возраст ребёнка: ${AGE_RU[slot.age]}. Требования к языку: ${AGE_DESC[slot.age]}.`,
    `Тема сказки: ${slot.topicName}. Персонажи — добрые и простые (зверята, дети, фантастические друзья).`,
    'Название сказки — короткое и доброе.',
    'Верни СТРОГО один JSON-объект без markdown и пояснений:',
    '{"title":{"ru":"...","uk":"...","en":"..."},"text":{"ru":"...","uk":"...","en":"..."}}',
    'text.ru — сказка на русском, text.uk — полноценный перевод на украинский, text.en — на английский.',
  ].join('\n');
}

function load() {
  try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return []; }
}

async function main() {
  const count = Number(process.argv[2] || 10);
  const have = load();
  const done = new Set(have.map((s) => s.id));
  const missing = plan().filter((s) => !done.has(s.id));
  console.log(`план: ${plan().length} сказок, есть ${have.length}, генерируем до ${count}`);
  if (!missing.length) { console.log('все сказки уже сгенерированы'); return; }
  for (const slot of missing.slice(0, count)) {
    process.stdout.write(`→ ${slot.id} (${slot.age}, ${slot.topicName})… `);
    try {
      const { value } = await ask(promptFor(slot), { log: () => {} });
      if (!value?.title?.ru || !value?.text?.ru) throw new Error('нет полей title/text');
      have.push({ id: slot.id, age: slot.age, topic: slot.topic, title: value.title, text: value.text });
      writeFileSync(FILE, JSON.stringify(have, null, 1));
      console.log(`ок (${value.text.ru.length} симв. ru)`);
    } catch (e) {
      console.log(`ПРОПУСК: ${e.message}`);
    }
  }
  console.log(`итого в библиотеке: ${load().length} сказок`);
}

await main();
