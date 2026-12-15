// F-27: достоверное подтверждение успешной ПЛАТНОЙ генерации.
// Workflow-проверка не должна считать успехом демонстрационную сказку: ответ обязан
// содержать непустые title и text и СТРОГО булевое demo === false. Отсутствие поля demo,
// demo: true, demo: null, demo: "false" и любые иные типы — ОШИБКА проверки (отсутствие
// поля не является доказательством реального обращения к OpenAI).
//
// Использование:
//   const { verifyPaidStoryResponse } = require('./verify-paid-response.cjs')
//   node lullaby/scripts/verify-paid-response.cjs <response.json>  # CLI: {"httpStatus":200,"body":{...}}
//
// Логика тестируема без обращения к настоящему OpenAI API (tests/verify-paid-response.test.ts).

/**
 * @param {number} httpStatus HTTP-статус ответа API
 * @param {unknown} payload разобранное тело ответа (JSON)
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function verifyPaidStoryResponse(httpStatus, payload) {
  if (!Number.isInteger(httpStatus) || httpStatus < 200 || httpStatus >= 300) {
    return { ok: false, reason: `HTTP ${httpStatus}: запрос завершился неуспешно` };
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false, reason: 'ответ не является JSON-объектом' };
  }
  const body = payload;
  const { title, text, demo } = body;
  if (typeof title !== 'string' || title.trim() === '') {
    return { ok: false, reason: 'поле title отсутствует или пустое' };
  }
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, reason: 'поле text отсутствует или пустое' };
  }
  if (!('demo' in body)) {
    return { ok: false, reason: 'поле demo отсутствует — это НЕ доказательство платной генерации' };
  }
  if (typeof demo !== 'boolean') {
    return { ok: false, reason: `поле demo имеет неожиданный тип ${demo === null ? 'null' : typeof demo} (ожидается boolean)` };
  }
  if (demo !== false) {
    return { ok: false, reason: 'demo: true — получена демонстрационная сказка, реальный OpenAI не вызывался' };
  }
  return { ok: true };
}

module.exports = { verifyPaidStoryResponse };

// CLI-режим для workflow: exit 0 при успехе (и ::notice::), exit 1 при ошибке (и ::error::)
if (require.main === module) {
  const { readFileSync } = require('node:fs');
  const input = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf-8'));
  const result = verifyPaidStoryResponse(input.httpStatus, input.body);
  if (result.ok) {
    console.log('::notice::Платная генерация подтверждена: HTTP-успех, непустые title/text, demo === false (boolean).');
    process.exit(0);
  }
  console.error(`::error::Платная генерация НЕ подтверждена: ${result.reason}`);
  process.exit(1);
}
