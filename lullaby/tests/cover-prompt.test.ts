// tests/cover-prompt.test.ts — безопасность промпта обложки.
// Главное требование проекта (безопасность детей — приоритет №1): в бесплатный
// генератор изображений НЕ уходят имя ребёнка, возраст, свободная тема и текст сказки.
// Промпт собирается строго из значений каталога, а изображения детей не генерируются
// вообще — даже если выбран герой «мальчик» или «девочка».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCoverPrompt, coverCacheKey, isCoverKey, COVER_STYLE } from '../lib/cover-prompt';

test('COVER: промпт собирается только из значений каталога', () => {
  const built = buildCoverPrompt({ world: 'forest', hero: 'fox', friend: 'owl' });
  assert.ok(built);
  assert.ok(built!.prompt.includes('magical night forest'), built!.prompt);
  assert.ok(built!.prompt.includes('little fox cub'), built!.prompt);
  assert.ok(built!.prompt.includes('little owl'), built!.prompt);
  assert.ok(built!.prompt.includes(COVER_STYLE), 'стиль закреплён в промпте');
  assert.equal(built!.world, 'forest');
  assert.equal(built!.hero, 'fox');
  assert.equal(built!.friend, 'owl');
});

test('COVER: детские данные в промпт не попадают, даже если их передать', () => {
  const dirty = {
    world: 'sea',
    hero: 'bear',
    friend: 'star',
    name: 'Саша',
    age: '4-5',
    customTopic: 'как Саша боялся собаки во дворе дома 12',
    text: 'Жил-был мальчик Саша, ему четыре года…',
    continuation: 'вчера мы ходили к врачу',
  } as Record<string, unknown>;
  const built = buildCoverPrompt(dirty);
  assert.ok(built);
  for (const leak of ['Саша', 'саша', '4-5', 'собаки', 'дворе', 'мальчик', 'четыре года', 'врачу']) {
    assert.ok(!built!.prompt.includes(leak), `в промпт попали детские данные: ${leak} -> ${built!.prompt}`);
  }
});

test('COVER: изображения детей не генерируются — «no people» всегда, герой мальчик/девочка без фигуры ребёнка', () => {
  for (const hero of ['boy', 'girl']) {
    const built = buildCoverPrompt({ world: 'kingdom', hero });
    assert.ok(built);
    assert.ok(built!.prompt.includes('no people'), `нет запрета на людей: ${built!.prompt}`);
    for (const human of ['boy', 'girl', 'child', 'kid', 'person', 'человек', 'ребён']) {
      assert.ok(!new RegExp(`\\b${human}\\b`, 'i').test(built!.prompt.replace('no people', '')), `фигура ребёнка в промпте: ${human}`);
    }
  }
  // и для звериных героев запрет на людей тоже остаётся
  const fox = buildCoverPrompt({ world: 'meadow', hero: 'fox' });
  assert.ok(fox!.prompt.includes('no people'));
});

test('COVER: неизвестные значения игнорируются, неизвестный мир — отказ (остаётся готовая обложка)', () => {
  assert.equal(buildCoverPrompt({ world: 'moon' }), null);
  assert.equal(buildCoverPrompt({}), null);
  assert.equal(buildCoverPrompt({ world: 'FOREST' }), null, 'регистр не угадывается');
  assert.equal(buildCoverPrompt({ world: '../secrets' }), null);
  assert.equal(buildCoverPrompt({ world: 42 }), null);
  const built = buildCoverPrompt({ world: 'winter', hero: 'dragon', friend: 'pegasus' });
  assert.ok(built);
  assert.equal(built!.hero, null, 'неизвестный герой отброшен');
  assert.equal(built!.friend, null, 'неизвестный друг отброшен');
  assert.ok(!built!.prompt.includes('dragon') && !built!.prompt.includes('pegasus'));
});

test('COVER: ключ кэша детерминирован и различается по мирам/героям', async () => {
  const a = await coverCacheKey(buildCoverPrompt({ world: 'forest', hero: 'fox' })!.prompt);
  const b = await coverCacheKey(buildCoverPrompt({ world: 'forest', hero: 'fox' })!.prompt);
  const c = await coverCacheKey(buildCoverPrompt({ world: 'forest', hero: 'bear' })!.prompt);
  const d = await coverCacheKey(buildCoverPrompt({ world: 'sea', hero: 'fox' })!.prompt);
  assert.equal(a, b, 'одинаковый набор — одинаковый ключ (кэш работает)');
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.ok(isCoverKey(a), `ключ должен быть 32 hex: ${a}`);
  assert.ok(!isCoverKey('../../etc/passwd') && !isCoverKey('ZZ') && !isCoverKey(null) && !isCoverKey('a'.repeat(31)));
});

test('COVER: каждый мир каталога имеет мотив в промпте', () => {
  for (const world of ['forest', 'space', 'sea', 'dinos', 'kingdom', 'animals', 'meadow', 'winter']) {
    const built = buildCoverPrompt({ world });
    assert.ok(built && built.prompt.length > 80, `нет мотива для мира ${world}`);
  }
});
