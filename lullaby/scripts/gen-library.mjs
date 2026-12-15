#!/usr/bin/env node
/**
 * Генератор готовой библиотеки сказок для lullaby («Сонный шёпот»).
 *
 * План: 3 возраста × 10 тем = 30 ячеек, по 3 сказки в каждой (90),
 * + по одной доп. сказке в девяти ячейках «больших» тем и одна дополнительная
 * для 6–8 «дружба» = 100 сказок.
 *
 * Темы — реальные id тем из lullaby/lib/types.ts (ситуативные).
 * Каждая сказка получает мир (world из adventures) и теги настроений (moods).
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
// темы — ровно те же id, что в lullaby/lib/types.ts (topics)
const TOPICS = [
  { id: 'dark', name: 'страх темноты: как стать смелее' },
  { id: 'habits', name: 'полезные привычки: чистить зубы, убирать игрушки' },
  { id: 'sleep', name: 'трудно уснуть: тихий вечерний ритуал' },
  { id: 'kindergarten', name: 'привыкание к детскому саду' },
  { id: 'sibling', name: 'братик или сестрёнка в семье' },
  { id: 'doctor', name: 'визит к врачу без страха' },
  { id: 'emotions', name: 'большие чувства: злость, обида, грусть' },
  { id: 'friends', name: 'дружба, ссоры и примирение' },
  { id: 'mistakes', name: 'когда не получается: учимся пробовать' },
  { id: 'kind', name: 'добрая уютная сказка просто на ночь' },
];
// миры (id из adventures в lullaby/lib/types.ts) — круговой подбор по слотам
const WORLDS = ['forest', 'space', 'sea', 'dinos', 'kingdom', 'animals', 'meadow', 'winter'];
// настроения для чипов «Сказки для каждого настроения»
const MOODS = {
  dark: ['brave', 'bedtime'], habits: ['bedtime'], sleep: ['bedtime'],
  kindergarten: ['adventure', 'brave'], sibling: ['kind', 'special'],
  doctor: ['brave', 'adventure'], emotions: ['kind', 'special'],
  friends: ['kind', 'adventure'], mistakes: ['brave', 'adventure'],
  kind: ['bedtime', 'kind'],
};
const AGE_DESC = {
  '2-3': 'очень простой язык, короткие предложения, повторы, 2–3 маленьких события; текст ~1300–1600 символов',
  '4-5': 'тёплые диалоги, 4–5 событий, яркие образы; текст ~2200–2600 символов',
  '6-8': 'небольшое приключение, герой делает выбор, добрый вывод без нравоучений; текст ~3000–3600 символов',
};
const AGE_RU = { '2-3': '2–3 года', '4-5': '4–5 лет', '6-8': '6–8 лет' };
const WORLD_RU = {
  forest: 'волшебный лес', space: 'космос и звёзды', sea: 'подводный мир',
  dinos: 'мир динозавров', kingdom: 'сказочное королевство', animals: 'мир животных',
  meadow: 'луг светлячков', winter: 'зимний дворец',
};

function plan() {
  const slots = [];
  const big = new Set(['dark', 'friends', 'kind']);
  let i = 0;
  for (const age of AGES) for (const t of TOPICS) {
    let count = 3;
    if (big.has(t.id)) count = 4;
    if (age === '6-8' && t.id === 'friends') count = 4;
    for (let n = 1; n <= count; n++) {
      slots.push({ id: `m-${age}-${t.id}-${n}`, age, topic: t.id, topicName: t.name, world: WORLDS[i++ % WORLDS.length] });
    }
  }
  return slots; // 20 ячеек × 3 + 9 × 4 + 1 × 4 = 60 + 36 + 4 = 100
}

function promptFor(slot) {
  return [
    'Ты пишешь готовые сказки на ночь для детского проекта «Сонный шёпот».',
    'Стиль: тёплый и бережный, без страшного, без суеты; короткие предложения;',
    'светлый спокойный финал — ребёнок засыпает с чувством безопасности.',
    `Возраст ребёнка: ${AGE_RU[slot.age]}. Требования к языку: ${AGE_DESC[slot.age]}.`,
    `Тема сказки: ${slot.topicName}.`,
    `Место действия: ${WORLD_RU[slot.world]}. Главные персонажи — добрые зверята или дети.`,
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
    process.stdout.write(`→ ${slot.id} (${slot.age}, ${slot.topicName}, ${slot.world})… `);
    try {
      const { value } = await ask(promptFor(slot), { log: () => {} });
      if (!value?.title?.ru || !value?.text?.ru) throw new Error('нет полей title/text');
      const moods = [...(MOODS[slot.topic] || [])];
      if (slot.world === 'animals') moods.push('animals');
      have.push({ id: slot.id, age: slot.age, topic: slot.topic, world: slot.world, moods, title: value.title, text: value.text });
      writeFileSync(FILE, JSON.stringify(have, null, 1));
      console.log(`ок (${value.text.ru.length} симв. ru)`);
    } catch (e) {
      console.log(`ПРОПУСК: ${e.message}`);
    }
  }
  console.log(`итого в библиотеке: ${load().length} сказок`);
}

await main();
