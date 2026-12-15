// PR-06: канон постоянных героев и миров (MASTER §5.2–5.3).
// Требования: каждый герой/друг/мир каталога имеет канон; канон попадает в промпт;
// непротиворечивость сериям (история/отношения сохраняются); F-05 — канон не добавляет
// лишних языковых директив.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heroes, friends, adventures, type StoryLength } from '../lib/types';
import { heroCanon, friendCanon, worldCanon, heroCanonLine, worldCanonLine } from '../lib/canon';
import { buildStorySystem, estimateStoryReserve, buildStoryUser, computeStoryUsed, STORY_MAX_TEXT } from '../lib/story';

const baseInput = {
  profile: { name: 'Соня', age: '4-5' as const, companion: 'мишка' },
  topic: 'kind' as const,
  continuation: '',
  customTopic: '',
  language: 'ru',
  length: 'long' as StoryLength,
  hero: 'Лисёнок',
  friend: 'Звёздочка',
  location: 'Волшебный лес',
  memory: ['Космос'],
};

test('CANON: каждый герой каталога имеет канон (характер/внешность/поведение/отношения/история)', () => {
  for (const h of heroes) {
    const c = heroCanon[h.id];
    assert.ok(c, `нет канона героя: ${h.id}`);
    for (const key of ['temperament', 'look', 'behavior', 'relations', 'history'] as const) {
      assert.ok(c[key] && c[key].length > 10, `герой ${h.id}: пустое поле ${key}`);
    }
  }
});

test('CANON: каждый друг каталога имеет канон', () => {
  for (const f of friends) {
    assert.ok(friendCanon[f.id], `нет канона друга: ${f.id}`);
  }
});

test('CANON: все восемь миров имеют правила/окружение/стилистику/сюжеты (MASTER §5.3)', () => {
  assert.equal(adventures.length, 8);
  for (const a of adventures) {
    const c = worldCanon[a.id];
    assert.ok(c, `нет канона мира: ${a.id}`);
    for (const key of ['rules', 'setting', 'style', 'plots'] as const) {
      assert.ok(c[key] && c[key].length > 10, `мир ${a.id}: пустое поле ${key}`);
    }
  }
});

test('CANON: канон героев и мира попадает в системный промпт', () => {
  const sys = buildStorySystem(baseInput);
  assert.ok(sys.includes('Канон героя: характер —'), 'канон героя отсутствует в промпте');
  assert.ok(sys.includes('Канон мира: правила —'), 'канон мира отсутствует в промпте');
  assert.ok(sys.includes('пушистым хвостом'), 'внешность Лисёнка должна быть в промпте');
  assert.ok(sys.includes('Мохнатые тропинки') || sys.includes('мохнатые тропинки'), 'окружение мира должно быть в промпте');
  // канон друга тоже присутствует
  assert.ok(sys.includes('живая звёздочка') || sys.includes('золотистым сиянием'), 'канон Звёздочки должен быть в промпте');
});

test('CANON: непротиворечивость сериям — история/отношения героя в промпте', () => {
  const sys = buildStorySystem(baseInput);
  assert.ok(sys.includes('Прежние приключения'), 'история героя нужна для узнаваемости в сериях');
  assert.ok(sys.includes('Отношения'), 'отношения героя нужны для постоянства персонажей');
});

test('F-05 (регрессия): канон НЕ добавляет лишних языковых директив', () => {
  for (const lang of ['ru', 'uk', 'en'] as const) {
    const sys = buildStorySystem({ ...baseInput, language: lang });
    const word = lang === 'ru' ? 'русском' : lang === 'uk' ? 'украинском' : 'английском';
    assert.ok(sys.includes(`на ${word} языке`), `нет директивы ${lang}`);
    for (const other of ['русском', 'украинском', 'английском']) {
      if (other !== word) {
        assert.ok(!sys.includes(`на ${other} языке`), `${lang}: лишний директив ${other}`);
      }
    }
  }
});

test('F-17 (регрессия): резерв покрывает фактическое потребление с каноном', () => {
  const input = { ...baseInput, profile: { name: 'А'.repeat(40), age: '4-5' as const, companion: 'Б'.repeat(60) } };
  const reserve = estimateStoryReserve(input);
  const system = buildStorySystem(input);
  const user = buildStoryUser({
    profile: input.profile, topic: 'kind', customTopic: '', continuation: 'ю'.repeat(800), language: 'ru',
  });
  const usedMax = computeStoryUsed(system, user, 'а'.repeat(STORY_MAX_TEXT));
  assert.ok(usedMax <= reserve.chars, `used ${usedMax} > reserve ${reserve.chars}`);
  // канон увеличил промпт — резерв вырос соразмерно (согласованность сохранена)
  assert.ok(system.length > 2000, 'канон должен присутствовать в промпте (длина)');
});
