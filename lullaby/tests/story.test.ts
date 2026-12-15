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

// F-13: резерв бюджета генерации зависит от выбранной длины
test('F-13: длинная сказка резервирует больше короткой (консервативная верхняя граница + надбавка)', () => {
  const { storyReserveChars, STORY_PROMPT_OVERHEAD } = require('../lib/story');
  const short = storyReserveChars('short');
  const medium = storyReserveChars('medium');
  const long = storyReserveChars('long');
  assert.equal(short, 1600 + STORY_PROMPT_OVERHEAD);
  assert.equal(medium, 3000 + STORY_PROMPT_OVERHEAD);
  assert.equal(long, 5200 + STORY_PROMPT_OVERHEAD);
  assert.ok(short < medium && medium < long);
  // верхние границы диапазонов из ТЗ: 1600 / 3000 / 5200
  assert.ok(long >= 5200);
});
