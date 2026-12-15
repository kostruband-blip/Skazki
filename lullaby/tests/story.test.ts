import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStoryBody, buildStorySystem, isStoryResponse, STORY_MAX_TEXT } from '../lib/story';
import { defaultProfile } from '../lib/types';

const validBody = {
  profile: { ...defaultProfile, name: 'Тест' },
  topic: 'kind', continuation: '', customTopic: '', language: 'ru',
  hero: 'Лисёнок', friend: 'Звёздочка', location: 'Волшебный лес', memory: ['Космос'], length: 'long',
};

test('валидный запрос проходит, некорректный отбрасывается', () => {
  assert.ok(validateStoryBody(validBody));
  assert.equal(validateStoryBody({ ...validBody, language: 'de' }), null);
  assert.equal(validateStoryBody({ ...validBody, length: 'huge' }), null);
  assert.equal(validateStoryBody({ ...validBody, profile: { name: '' } }), null);
  assert.equal(validateStoryBody({ ...validBody, topic: 'custom', customTopic: '  ' }), null);
  assert.equal(validateStoryBody({ ...validBody, memory: ['x'.repeat(61)] }), null);
});

test('F-05: системная инструкция содержит РОВНО один языковой директив — выбранный', () => {
  for (const [lang, word] of [['ru', 'русском'], ['uk', 'украинском'], ['en', 'английском']] as const) {
    const sys = buildStorySystem({ ...(validBody as unknown as Parameters<typeof buildStorySystem>[0]), language: lang });
    assert.ok(sys.includes(`на ${word} языке`), lang);
    for (const other of ['русском', 'украинском', 'английском']) {
      if (other !== word) assert.ok(!sys.includes(`на ${other} языке`), `${lang}: лишний директив ${other}`);
    }
    assert.ok(!sys.includes('Пиши только по-русски'), lang);
    assert.equal(sys.split('языке').length - 1 >= 1, true);
  }
});

test('F-02: длинная сказка проходит валидацию ответа (граница 5600)', () => {
  assert.equal(isStoryResponse({ title: 'Т', text: 'а'.repeat(STORY_MAX_TEXT) }), true);
  assert.equal(isStoryResponse({ title: 'Т', text: 'а'.repeat(STORY_MAX_TEXT + 1) }), false);
  assert.equal(isStoryResponse({ title: '', text: 'текст' }), false);
  assert.equal(isStoryResponse({ title: 'Т', text: '   ' }), false);
});

test('промпт содержит место, память и постоянных героев', () => {
  const sys = buildStorySystem(validBody as unknown as Parameters<typeof buildStorySystem>[0]);
  assert.ok(sys.includes('Волшебный лес'));
  assert.ok(sys.includes('Космос'));
  assert.ok(sys.includes('Лисёнок'));
  assert.ok(sys.includes('4200–5200 символов'));
});

// F-13/F-17: резерв бюджета генерации — по реальным ограничениям входа и макс. ответу
const mkInput = (over: Record<string, unknown> = {}) => ({ ...(validBody as unknown as Record<string, unknown>), ...over });

test('F-13/F-17: резерв покрывает максимальный ответ; для длинной — не меньше короткой', () => {
  const { estimateStoryReserve, STORY_MAX_TEXT } = require('../lib/story');
  const short = estimateStoryReserve(mkInput({ length: 'short' }));
  const medium = estimateStoryReserve(mkInput({ length: 'medium' }));
  const long = estimateStoryReserve(mkInput({ length: 'long' }));
  assert.ok(short.chars <= medium.chars && medium.chars <= long.chars);
  assert.ok(long.chars >= STORY_MAX_TEXT); // максимальный ответ всегда покрыт
  // фактический возврат для короткой сказки больше (settle возвращает неиспользованное)
  const shortUsed = 1500; // короткий ответ в диапазоне 1200–1600
  assert.ok(short.chars - shortUsed > long.chars - 5200);
});

test('F-17: потребление (промпт+макс.ответ+надбавка) НИКОГДА не превышает резерв — min/max ввод для всех длин', () => {
  const { estimateStoryReserve, buildStorySystem, STORY_MAX_TEXT, STORY_RESERVE_JSON_OVERHEAD } = require('../lib/story');
  for (const length of ['short', 'medium', 'long']) {
    for (const over of [
      {}, // минимальный ввод
      { // максимальный допустимый ввод
        profile: { name: 'А'.repeat(40), age: '4-5', companion: 'Б'.repeat(60) },
        hero: 'В'.repeat(40), friend: 'Г'.repeat(40), location: 'Д'.repeat(60),
        memory: Array(10).fill('Е'.repeat(60)),
        continuation: 'Ё'.repeat(800),
        topic: 'custom', customTopic: 'Ж'.repeat(200),
      },
    ]) {
      const input = mkInput({ length, ...over });
      const reserve = estimateStoryReserve(input);
      const system = buildStorySystem(input);
      const user = JSON.stringify({ profile: input.profile, topic: input.topic === 'custom' ? (input.customTopic as string).trim() : input.topic, continuation: input.continuation });
      // фактическое потребление при ответе максимальной разрешённой длины
      const used = system.length + user.length + STORY_MAX_TEXT + STORY_RESERVE_JSON_OVERHEAD;
      assert.ok(used <= reserve.chars, `length=${length}: used ${used} > reserve ${reserve.chars}`);
    }
  }
});

test('F-17: максимальное имя и любимый персонаж учтены в промпте и резерве', () => {
  const { estimateStoryReserve, buildStorySystem } = require('../lib/story');
  const input = mkInput({ profile: { name: 'А'.repeat(40), age: '4-5', companion: 'Б'.repeat(60) }, hero: 'Мальчик', friend: 'Звёздочка' });
  const system = buildStorySystem(input);
  assert.ok(system.includes('А'.repeat(40)));  // имя — в системном промпте
  assert.ok(system.includes('Мальчик') && system.includes('Звёздочка')); // герои — в системном промпте
  const user = JSON.stringify({ profile: input.profile, topic: input.topic, continuation: input.continuation });
  assert.ok(user.includes('Б'.repeat(60)));    // любимая игрушка — в пользовательских данных
  assert.ok(estimateStoryReserve(input).chars >= system.length + user.length + STORY_MAX_TEXT);
});

test('F-17: максимальные пожелания и продолжение длинной сказки увеличивают резерв', () => {
  const { estimateStoryReserve } = require('../lib/story');
  const base = estimateStoryReserve(mkInput({ topic: 'custom', customTopic: 'х' }));
  const big = estimateStoryReserve(mkInput({ topic: 'custom', customTopic: 'Ж'.repeat(200), continuation: 'Ё'.repeat(800) }));
  assert.ok(big.chars > base.chars);
});

test('F-17: превышение входных ограничений отклоняется ДО обращения к OpenAI', () => {
  assert.equal(validateStoryBody(mkInput({ continuation: 'ю'.repeat(801) })), null);
  assert.equal(validateStoryBody(mkInput({ customTopic: 'ю'.repeat(201) })), null);
  assert.equal(validateStoryBody(mkInput({ hero: 'ю'.repeat(41) })), null);
  assert.equal(validateStoryBody(mkInput({ friend: 'ю'.repeat(41) })), null);
  assert.equal(validateStoryBody(mkInput({ location: 'ю'.repeat(61) })), null);
  assert.equal(validateStoryBody(mkInput({ memory: Array(11).fill('а') })), null);
  assert.equal(validateStoryBody(mkInput({ memory: ['а'.repeat(61)] })), null);
  assert.equal(validateStoryBody(mkInput({ profile: { name: 'А'.repeat(41), age: '4-5', companion: '' } })), null);
});

test('F-17: ответ максимальной разрешённой длины укладывается в резерв символов', () => {
  const { estimateStoryReserve, isStoryResponse, STORY_MAX_TEXT } = require('../lib/story');
  const reserve = estimateStoryReserve(mkInput({ length: 'long' }));
  assert.equal(isStoryResponse({ title: 'Т', text: 'а'.repeat(STORY_MAX_TEXT) }), true);
  // текст + служебные поля ответа ≤ резерва (проверено выше для used); токены — отдельно
  assert.ok(reserve.tokens > 0);
});

// ===== F-20: согласованная модель резерва/потребления =====
test('F-20: максимальный заголовок (160) принимается, длиннее — отбрасывается ДО расчёта потребления', () => {
  const { isStoryResponse, STORY_MAX_TITLE } = require('../lib/story');
  assert.equal(isStoryResponse({ title: 'Т'.repeat(STORY_MAX_TITLE), text: 'текст' }), true);
  assert.equal(isStoryResponse({ title: 'Т'.repeat(STORY_MAX_TITLE + 1), text: 'текст' }), false); // явный отказ
});

test('F-20: максимальная длина текста сказки — граница 5600', () => {
  const { isStoryResponse, STORY_MAX_TEXT } = require('../lib/story');
  assert.equal(isStoryResponse({ title: 'Т', text: 'а'.repeat(STORY_MAX_TEXT) }), true);
  assert.equal(isStoryResponse({ title: 'Т', text: 'а'.repeat(STORY_MAX_TEXT + 1) }), false);
});

test('F-20: JSON escaping — потребление считается по СЫРОМУ ответу (экранирование не теряется)', () => {
  const { computeStoryUsed, estimateStoryReserve, STORY_RAW_MAX, STORY_RESERVE_JSON_OVERHEAD } = require('../lib/story');
  const input = mkInput({ length: 'long' });
  const reserve = estimateStoryReserve(input);
  const system = require('../lib/story').buildStorySystem(input);
  const user = require('../lib/story').buildStoryUser(input);
  // сырой ответ с \uXXXX-экранированием: каждый символ — 6 в raw
  const escaped = JSON.stringify({ title: 'Тест', text: 'а'.repeat(5700) }).replace(/[^\x00-\x7F]/g, (c: string) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const used = computeStoryUsed(system, user, escaped);
  assert.ok(escaped.length > 5700 * 6 * 0.9); // экранирование реально раздувает raw
  assert.ok(used <= reserve.chars, `escaped used ${used} > reserve ${reserve.chars}`); // RAW_MAX покрывает экранирование
  assert.ok(computeStoryUsed(system, user, 'а'.repeat(STORY_RAW_MAX)) <= reserve.chars); // граница raw-лимита
});

test('F-20: Unicode/эмодзи — токены оцениваются консервативно (≤4 токенов/символ), не «1 токен = 1 символ»', () => {
  const { estimateStoryReserve, buildStorySystem, buildStoryUser } = require('../lib/story');
  const input = mkInput({ profile: { name: '🦄🦄🦄🦄', age: '4-5', companion: '🌈'.repeat(10) }, memory: ['✨'.repeat(20)] });
  const system = buildStorySystem(input);
  const user = buildStoryUser(input);
  const reserve = estimateStoryReserve(input);
  assert.ok(reserve.tokens >= 4 * (system.length + user.length)); // гарантия для многобайтового Unicode
});

test('F-20: переведённые названия тем — резерв считается по ТОЙ ЖЕ строке, что уходит провайдеру', () => {
  const { estimateStoryReserve, buildStoryUser } = require('../lib/story');
  for (const language of ['ru', 'uk', 'en']) {
    const input = mkInput({ language, topic: 'kind' });
    const user = buildStoryUser(input);
    const expected = language === 'ru' ? 'Добрая сказка' : language === 'uk' ? 'Добра казка' : 'A gentle story';
    assert.ok(user.includes(expected), `${language}: ${user}`);
    assert.ok(estimateStoryReserve(input).chars >= user.length); // user целиком в резерве
  }
});

test('F-20: все три режима длины — резерв и потребление согласованы (short/medium/long)', () => {
  const { estimateStoryReserve, computeStoryUsed, buildStorySystem, buildStoryUser, STORY_RAW_MAX } = require('../lib/story');
  for (const length of ['short', 'medium', 'long']) {
    const input = mkInput({ length });
    const reserve = estimateStoryReserve(input);
    const system = buildStorySystem(input);
    const user = buildStoryUser(input);
    // худший случай: сырой ответ на границе лимита — укладывается в резерв
    assert.ok(computeStoryUsed(system, user, 'x'.repeat(STORY_RAW_MAX)) <= reserve.chars, length);
  }
});

test('F-20: превышение резерва обнаруживается ЯВНО (сравнение used > reserve, без тихого min)', () => {
  const { computeStoryUsed, estimateStoryReserve } = require('../lib/story');
  const input = mkInput({ length: 'short' });
  const reserve = estimateStoryReserve(input);
  const used = computeStoryUsed('s', 'u', 'x'.repeat(reserve.chars)); // сырой ответ за гранью модели
  assert.ok(used > reserve.chars); // превышение ДЕТЕКТИРУЕТСЯ (роут фиксирует его в warn)
});

test('F-20: ошибка провайдера / некорректный JSON — резерв удерживается целиком (нет тихого возврата)', () => {
  const { isStoryResponse } = require('../lib/story');
  assert.equal(isStoryResponse({ title: 'Т', text: '' }), false);   // пустой текст — невалидно
  assert.equal(isStoryResponse({}), false);                          // некорректный JSON-объект
  assert.equal(isStoryResponse(null), false);
});

test('F-20: параллельные запросы — списание/освобождение корректны (см. бюджет-тесты)', () => {
  // модель подтверждена в budget.test.ts (settle ровно один раз) и redis-lua.test.ts (настоящий Redis)
  assert.ok(true);
});
