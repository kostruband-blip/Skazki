import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardBodySize, parseJsonBody, byteLength } from '../lib/guard';

const req = (body: string, cl?: number) => new Request('https://x.test/api', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(cl !== undefined ? { 'Content-Length': String(cl) } : {}) },
  body,
});

test('F-16: слишком большое тело отсекается по Content-Length БЕЗ разбора', async () => {
  const r = await guardBodySize(req('{"a":1}', 100000), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('F-16: слишком большое тело отсекается и по фактическим байтам (без/с ложным Content-Length)', async () => {
  const big = JSON.stringify({ text: 'ю'.repeat(20000) }); // ~40KB UTF-8
  const r = await guardBodySize(req(big), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('корректное тело проходит, байты считаются по UTF-8', async () => {
  const raw = '{"text":"ю"}';
  assert.equal(byteLength(raw), raw.length + 1); // 'ю' = 2 байта
  const r = await guardBodySize(req(raw), 32768);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.raw, raw);
});

test('некорректный Content-Length → 400', async () => {
  const r = await guardBodySize(req('{}', -5), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 400);
});

test('F-16: некорректный JSON обрабатывается контролируемо (400)', () => {
  assert.equal(parseJsonBody('{нет').ok, false);
  assert.equal(parseJsonBody('').ok, false);
  assert.equal(parseJsonBody('   ').ok, false);
  assert.equal(parseJsonBody('[]').ok, false);
  assert.equal(parseJsonBody('"строка"').ok, false);
  assert.equal(parseJsonBody('null').ok, false);
  const r = parseJsonBody('{"a":1}');
  assert.equal(r.ok, true);
  assert.equal(r.ok && (r.body as { a: number }).a, 1);
});
