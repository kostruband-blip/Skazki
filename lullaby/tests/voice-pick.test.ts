// Владелец прислал три скриншота главной страницы (2026-12-23):
// английский — 4 голоса, русский — 1 («Google русский»), украинский — голоса нет вовсе.
// Сайт отвечал украинской семье «попробуйте другое устройство», хотя русский голос
// на том же устройстве есть. Тишина хуже акцента — но предупредить обязаны.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickBrowserVoice, voicesForLanguage, langBase, VOICE_LANG_FALLBACK } from '../lib/voice-pick';

// ровно то, что видно на скриншотах владельца
const DEVICE = [
  { name: 'Google US English', lang: 'en-US', voiceURI: 'en-1' },
  { name: 'Google UK English Female', lang: 'en-GB', voiceURI: 'en-2' },
  { name: 'Google UK English Male', lang: 'en-GB', voiceURI: 'en-3' },
  { name: 'Microsoft Aria', lang: 'en-US', voiceURI: 'en-4' },
  { name: 'Google русский', lang: 'ru-RU', voiceURI: 'ru-1' },
];

test('ГОЛОСА: основа языка берётся из любого тега', () => {
  assert.equal(langBase('ru-RU'), 'ru');
  assert.equal(langBase('uk_UA'), 'uk');
  assert.equal(langBase('EN-us'), 'en');
  assert.equal(langBase(''), '');
});

test('ГОЛОСА: повторяем картину со скриншотов владельца', () => {
  assert.equal(voicesForLanguage(DEVICE, 'en').length, 4, 'по-английски четыре голоса');
  assert.equal(voicesForLanguage(DEVICE, 'ru').length, 1, 'по-русски один — Google русский');
  assert.equal(voicesForLanguage(DEVICE, 'uk').length, 0, 'по-украински нет ни одного');
});

test('ЗАПАСНОЙ ГОЛОС: украинскую сказку прочитает русский голос вместо тишины', () => {
  const picked = pickBrowserVoice(DEVICE, 'uk');
  assert.equal(picked.available.length, 0, 'родного голоса нет');
  assert.ok(picked.voice, 'но голос всё подобран — тишины не будет');
  assert.equal(picked.voice!.name, 'Google русский');
  assert.equal(picked.fallbackLang, 'ru', 'и мы честно знаем, что он запасной');
});

test('ЗАПАСНОЙ ГОЛОС: русская сказка берёт свой голос, запасной не нужен', () => {
  const picked = pickBrowserVoice(DEVICE, 'ru');
  assert.equal(picked.voice!.name, 'Google русский');
  assert.equal(picked.fallbackLang, null, 'предупреждать не о чем');
});

test('ЗАПАСНОЙ ГОЛОС: русский при отсутствии русского голоса берёт украинский', () => {
  const onlyUkrainian = [{ name: 'Google українська', lang: 'uk-UA', voiceURI: 'uk-1' }];
  const picked = pickBrowserVoice(onlyUkrainian, 'ru');
  assert.equal(picked.voice!.name, 'Google українська');
  assert.equal(picked.fallbackLang, 'uk');
});

test('ЗАПАСНОЙ ГОЛОС: английский не подменяется русским или украинским', () => {
  assert.deepEqual(VOICE_LANG_FALLBACK.en ?? [], [], 'для английского замены нет');
  const onlyRu = [{ name: 'Google русский', lang: 'ru-RU', voiceURI: 'ru-1' }];
  const picked = pickBrowserVoice(onlyRu, 'en');
  assert.equal(picked.voice, undefined, 'лучше честно сказать «голоса нет», чем читать невпопад');
});

test('ВЫБОР РОДИТЕЛЯ: сохранённый голос важнее первого попавшегося', () => {
  const picked = pickBrowserVoice(DEVICE, 'en', 'en-3');
  assert.equal(picked.voice!.voiceURI, 'en-3', 'выбранный голос и используется');
  const unknown = pickBrowserVoice(DEVICE, 'en', 'нет-такого');
  assert.equal(unknown.voice!.voiceURI, 'en-1', 'неизвестный выбор не ломает чтение');
});

test('ГОЛОСА: пустой список устройства не ломает подбор', () => {
  const picked = pickBrowserVoice([], 'ru');
  assert.equal(picked.voice, undefined);
  assert.equal(picked.available.length, 0);
  assert.equal(picked.fallbackLang, null);
});
