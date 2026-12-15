import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';

// F-27: логика подтверждения платной генерации (verifyPaidStoryResponse) — тестируема
// без обращения к настоящему OpenAI API; тесты не расходуют реальные средства.
// путь через __dirname: тест компилируется в .test-dist/tests/, скрипт — в lullaby/scripts/
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifyPaidStoryResponse } = require(path.resolve(__dirname, '../../scripts/verify-paid-response.cjs')) as {
  verifyPaidStoryResponse: (status: number, payload: unknown) => { ok: true } | { ok: false; reason: string };
};

const goodBody = { title: 'Тихая сказка', text: 'Жил-был малыш. Конец.', demo: false };

test('F-27: успех только при непустых title/text и строго boolean demo === false', () => {
  // успех: непустые title/text + demo: false (boolean)
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody }).ok, true);
  // demo: true — демонстрационная сказка, не успех
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody, demo: true }).ok, false);
  // поле demo отсутствует — не доказательство платной генерации
  const r2 = verifyPaidStoryResponse(200, { title: goodBody.title, text: goodBody.text });
  assert.equal(r2.ok, false);
  assert.match((r2 as { reason: string }).reason, /отсутствует/);
  // demo: null — не boolean
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody, demo: null }).ok, false);
  // demo: "false" (строка) — не boolean
  const r3 = verifyPaidStoryResponse(200, { ...goodBody, demo: 'false' });
  assert.equal(r3.ok, false);
  assert.match((r3 as { reason: string }).reason, /тип/);
  // пустой title / пустой text — ошибка
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody, title: '' }).ok, false);
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody, title: '   ' }).ok, false);
  assert.equal(verifyPaidStoryResponse(200, { ...goodBody, text: '' }).ok, false);
  // HTTP 4xx/5xx — ошибка
  assert.equal(verifyPaidStoryResponse(429, goodBody).ok, false);
  assert.equal(verifyPaidStoryResponse(500, goodBody).ok, false);
  // не-объект в теле — ошибка
  assert.equal(verifyPaidStoryResponse(200, null).ok, false);
  assert.equal(verifyPaidStoryResponse(200, 'строка').ok, false);
});
