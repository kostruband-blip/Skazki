// ЭТАП 1 (стабилизация): покрытие i18n и строк ошибок плеера.
// Требование MASTER: RU/UK/EN сохраняются; строки ошибок должны быть переведены.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translations, translate, type Language } from '../lib/i18n';

// Ключевые строки ошибок воспроизведения/озвучки — обязательны во всех локалях.
const errorStrings = [
  'Не удалось воспроизвести аудио. Попробуйте ещё раз.',
  'Не удалось загрузить озвучку. Попробуйте ещё раз.',
  'Не удалось включить голос браузера. Попробуйте ещё раз.',
  'Не удалось начать воспроизведение.',
];

test('ЭТАП 1: строки ошибок плеера присутствуют в словаре (RU→UK/EN)', () => {
  for (const s of errorStrings) {
    const entry = translations[s];
    assert.ok(entry, `нет перевода для: ${s}`);
    assert.equal(entry.length, 2);
    assert.ok(entry[0].trim().length > 0, `пустой uk-перевод: ${s}`);
    assert.ok(entry[1].trim().length > 0, `пустой en-перевод: ${s}`);
  }
});

test('UI кабинета: ключевые строки переведены на UK/EN', () => {
  const accountStrings = [
    'Регистрация родителя', 'Детские профили', 'Активные сессии', 'Удаление аккаунта',
    'Смена пароля', 'Забыли пароль?', 'Аккаунт',
  ];
  for (const s of accountStrings) {
    const entry = translations[s];
    assert.ok(entry, `нет перевода для: ${s}`);
    assert.ok(entry[0].trim().length > 0 && entry[1].trim().length > 0, `пустой перевод: ${s}`);
  }
});

test('ЭТАП 1: translate() возвращает перевод для uk и en по ключу-строке', () => {
  const key = 'Не удалось воспроизвести аудио. Попробуйте ещё раз.';
  assert.equal(translate('ru', key), key);
  assert.equal(translate('uk', key), 'Не вдалося відтворити аудіо. Спробуйте ще раз.');
  assert.equal(translate('en', key), 'Could not play the audio. Please try again.');
});

test('ЭТАП 1: неизвестная строка возвращается как есть (fallback без падений)', () => {
  const missing = 'Такой строки нет в словаре 12345';
  for (const lang of ['ru', 'uk', 'en'] as Language[]) {
    assert.equal(translate(lang, missing), missing);
  }
});

test('ЭТАП 1: все записи словаря — пары [uk, en] без пустых переводов', () => {
  for (const [key, value] of Object.entries(translations)) {
    assert.equal(value.length, 2, `не пара переводов: ${key}`);
    assert.ok(value[0].trim().length > 0, `пустой uk: ${key}`);
    assert.ok(value[1].trim().length > 0, `пустой en: ${key}`);
  }
});
