// Жалоба владельца (2026-12-23): «сказка создалась, картинка есть, но звука чтения нет».
// Причина: весь текст отдавался браузеру одной речевой единицей, а длинные тексты
// Chromium читает молча или обрывает через 15 секунд. Лечение — чтение короткими фразами.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitForSpeech, estimateSpeechSeconds, spokenChars, SPEECH_CHUNK_MAX } from '../lib/browser-voice';
import { normalizeChildName, restoreName, NAME_TOKEN } from '../lib/openai-client';

// настоящая сказка от нейросети, присланная владельцем (фрагмент)
const REAL_STORY = `В одном очень красивом Волшебном лесу, где на деревьях вместо обычных листьев иногда мерцают крошечные фонарики, жил-был маленький серый зайчик. Его звали ${NAME_TOKEN}. У него были самые длинные и мягкие ушки на свете, которые умели слышать, как растёт трава и как шепчутся облака. ${NAME_TOKEN} был очень чутким и иногда немножко застенчивым, но внутри его пушистой грудки билось очень храброе сердце.

Сегодня в лесу был особенный день. На опушке открылась Поляна Чудес — это было место, где маленькие зверята могли играть, учиться новому и заводить друзей, пока их родители занимались важными лесными делами.

— Не спеши, мой маленький друг, — раздался тихий, очень спокойный голос. Это была Черепашка, верная подруга, которая всегда знала дорогу к спокойствию. Её узорчатый панцирь мягко светился в лучах утреннего солнца. — Каждый большой путь начинается с одного маленького шага.

Сейчас Волшебный лес медленно укрывается одеялом из мягкого тумана. Светлячки-фонарики светят вполсилы, чтобы не мешать снам. Ручеёк-колыбельная поёт свою бесконечную тихую песню. Спи, мой храбрый [ИМЯ], завтра будет новый чудесный день.`;

test('ЧТЕНИЕ ВСЛУХ: длинная сказка режется на короткие фразы, а не читается одним куском', () => {
  const text = restoreName(REAL_STORY, 'юра');
  assert.ok(text.length > 900, `текст настоящей сказки длинный, сейчас ${text.length} знаков`);
  const chunks = splitForSpeech(text);
  assert.ok(chunks.length > 5, `получилось кусков: ${chunks.length}`);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= SPEECH_CHUNK_MAX, `кусок длиннее предела: ${chunk.length}`);
    assert.ok(chunk.trim().length > 0, 'пустых кусков нет');
  }
  // текст не потерялся: склеенные куски содержат те же слова
  const joined = chunks.join(' ').replace(/\s+/g, ' ');
  for (const word of ['Волшебном', 'фонарики', 'зайчик', 'Поляна', 'Чудес']) {
    assert.ok(joined.includes(word), `слово «${word}» потерялось`);
  }
});

test('ЧТЕНИЕ ВСЛУХ: очень длинное предложение без точек тоже режется', () => {
  const long = 'слово '.repeat(120).trim() + '.';
  const chunks = splitForSpeech(long);
  assert.ok(chunks.length > 3, `кусков: ${chunks.length}`);
  for (const chunk of chunks) assert.ok(chunk.length <= SPEECH_CHUNK_MAX);
  assert.equal(chunks.join(' ').split(' ').length, 120, 'ни одно слово не потеряно');
});

test('ЧТЕНИЕ ВСЛУХ: пустой и пробельный текст не ломают чтение', () => {
  assert.deepEqual(splitForSpeech(''), []);
  assert.deepEqual(splitForSpeech('   \n\n  '), []);
  assert.deepEqual(splitForSpeech('Спи, малыш.'), ['Спи, малыш.']);
});

test('ЧТЕНИЕ ВСЛУХ: таймер плеера теперь идёт, а не показывает вечные 0:00', () => {
  const text = restoreName(REAL_STORY, 'юра');
  const chunks = splitForSpeech(text);
  const total = estimateSpeechSeconds(text, 0.8);
  assert.ok(total > 20, `примерная длительность: ${total} с`);
  assert.ok(spokenChars(chunks, 0) === 0, 'в начале прочитано ноль знаков');
  assert.ok(spokenChars(chunks, 3) > 0, 'после трёх фраз прочитано больше нуля');
  assert.ok(spokenChars(chunks, chunks.length) >= text.replace(/\s+/g, ' ').trim().length, 'в конце прочитан весь текст');
});

test('ИМЯ РЕБЁНКА: пишется с большой буквы, даже если набрали строчными', () => {
  assert.equal(normalizeChildName('юра'), 'Юра');
  assert.equal(normalizeChildName('  юра  '), 'Юра');
  assert.equal(normalizeChildName('анна мария'), 'Анна Мария');
  assert.equal(normalizeChildName('жан-поль'), 'Жан-Поль');
  assert.equal(normalizeChildName('Маша'), 'Маша', 'уже правильное имя не портится');
  assert.equal(normalizeChildName(''), '');
});

test('ИМЯ РЕБЁНКА: в сказке владельца «Его звали юра» стало «Его звали Юра»', () => {
  const text = restoreName(`Его звали ${NAME_TOKEN}. ${NAME_TOKEN} был очень чутким.`, 'юра');
  assert.equal(text, 'Его звали Юра. Юра был очень чутким.');
  assert.ok(!/(^|[^А-Яа-яЁё])юра/.test(text), 'имени строчными больше нет');
});
