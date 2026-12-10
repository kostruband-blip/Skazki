import test from 'node:test';
import assert from 'node:assert/strict';
import { findStubs, xmlWellFormed, auditImages, checkLocales } from '../qa.mjs';

test('findStubs ловит заглушки, но не слова-двойники', () => {
  assert.deepEqual(findStubs('TODO: дописать'), ['TODO']);
  assert.ok(findStubs('Здесь lorem ipsum').includes('lorem'));
  assert.ok(findStubs('banana financing').length === 0, 'banana не должна совпадать с nan');
  assert.equal(findStubs('value = NaN').length, 1);
  assert.equal(findStubs('обычный текст без мусора').length, 0);
});

test('xmlWellFormed принимает валидный SVG и ломанный — нет', () => {
  assert.equal(xmlWellFormed('<svg xmlns="x"><g><circle cx="1"/></g></svg>'), true);
  assert.equal(xmlWellFormed('<svg><g><circle></svg>'), false);
  assert.equal(xmlWellFormed('<svg><path d="M0 0"/></svg>'), true);
});

test('checkLocales: хороший блок проходит, русизм и пустой перевод — нет', () => {
  const ok = {
    title: { ru: 'Приветствие', uk: 'Привітання', en: 'Hello' },
    body: { ru: 'Текст', uk: 'Текст українською', en: 'Text' }
  };
  assert.deepEqual(checkLocales(ok), []);
  const badRu = { title: { ru: 'Приветствие', uk: '', en: 'Hello' } };
  assert.ok(checkLocales(badRu).some((e) => e.includes('пустой перевод')));
  const rusism = { title: { ru: 'Сказка', uk: 'Казка про сказка', en: 'Tale' } };
  assert.ok(checkLocales(rusism).some((e) => e.includes('русизм')));
  const noUkLetters = { title: { ru: 'A', uk: 'B', en: 'C' } };
  assert.ok(checkLocales(noUkLetters).some((e) => e.includes('і/ї/є/ґ')));
});

test('auditImages: файлы приложения safekids проходят аудит', async () => {
  const { readFileSync } = await import('node:fs');
  const app = JSON.parse(readFileSync(new URL('../../apps/safekids/app.json', import.meta.url)));
  const errors = auditImages(app, new URL('../../apps/safekids', import.meta.url).pathname);
  assert.deepEqual(errors, []);
});
