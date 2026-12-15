import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardBodySize, parseJsonBody, byteLength } from '../lib/guard';

// --- хелперы: синтетические Request с потоковым телом ---
const streamRequest = (chunks: (Uint8Array | Error)[], headers: Record<string, string> = {}): Request => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        if (c instanceof Error) { controller.error(c); return; }
        controller.enqueue(c);
      }
      controller.close();
    },
  });
  return new Request('https://x.test/api', { method: 'POST', body: stream, duplex: 'half', headers } as RequestInit & { duplex: 'half' });
};

const endlessRequest = (chunk: Uint8Array): { req: Request; produced: () => number; cancelled: () => boolean } => {
  let produced = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      produced += 1;
      controller.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  });
  return {
    req: new Request('https://x.test/api', { method: 'POST', body: stream, duplex: 'half' } as RequestInit & { duplex: 'half' }),
    produced: () => produced,
    cancelled: () => cancelled,
  };
};

const bytes = (s: string) => new TextEncoder().encode(s);

test('F-16: слишком большое тело отсекается по Content-Length БЕЗ чтения', async () => {
  const r = await guardBodySize(streamRequest([bytes('{"a":1}')], { 'Content-Length': '100000' }), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('F-18: тело ровно на границе лимита проходит', async () => {
  const body = 'ю'.repeat(16384); // 32768 байт UTF-8
  assert.equal(byteLength(body), 32768);
  const r = await guardBodySize(streamRequest([bytes(body)]), 32768);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.raw.length, 16384);
});

test('F-18: тело на один байт больше лимита → 413', async () => {
  const body = 'ю'.repeat(16384) + 'a'; // 32769 байт
  const r = await guardBodySize(streamRequest([bytes(body)]), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('F-18: чтение прекращается при превышении, поток отменяется (не дочитывается)', async () => {
  const chunk = new Uint8Array(4096);
  const { req, produced, cancelled } = endlessRequest(chunk);
  const r = await guardBodySize(req, 10000);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
  assert.equal(cancelled(), true);          // остаток потока отменён
  assert.ok(produced() <= 5, `продолжало читать: ${produced()} чанков`); // ~3 чанка до лимита + буфер
});

test('F-18: большой запрос БЕЗ Content-Length отсекается по фактическим байтам', async () => {
  const parts = Array(20).fill(bytes('ю'.repeat(1000))); // 40KB
  const r = await guardBodySize(streamRequest(parts), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('F-18: ложный маленький Content-Length не помогает — поток всё равно отсекается', async () => {
  const parts = Array(20).fill(bytes('ю'.repeat(1000)));
  const r = await guardBodySize(streamRequest(parts, { 'Content-Length': '10' }), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
});

test('F-18: Unicode/кириллица считаются байтами, а не символами', async () => {
  const cyr = 'а'.repeat(20000); // 2 байта/символ = 40000 байт при 20000 символах
  const r = await guardBodySize(streamRequest([bytes(cyr)]), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 413);
  const okR = await guardBodySize(streamRequest([bytes('а'.repeat(10000))]), 32768); // 20000 байт
  assert.equal(okR.ok, true);
});

test('F-18: поток из нескольких частей собирается корректно', async () => {
  const parts = [bytes('{"a"'), bytes(':'), bytes('1}'), bytes('')];
  const r = await guardBodySize(streamRequest(parts), 1024);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.raw, '{"a":1}');
});

test('F-18: ошибка чтения потока → контролируемый 400', async () => {
  const r = await guardBodySize(streamRequest([bytes('{"a"'), new Error('network reset')]), 1024);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 400);
});

test('F-18: пустое тело → ok с пустой строкой; разбор даст контролируемый 400', async () => {
  const r = await guardBodySize(streamRequest([]), 1024);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.raw, '');
  assert.equal(parseJsonBody('').ok, false);
});

test('F-18: отсутствие тела (null body) обрабатывается корректно', async () => {
  const req = new Request('https://x.test/api', { method: 'GET' });
  const r = await guardBodySize(req, 1024);
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.raw, '');
});

test('F-18: невалидный UTF-8 в потоке → контролируемый 400', async () => {
  const badUtf8 = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]); // { <битые байты> }
  const r = await guardBodySize(streamRequest([badUtf8]), 1024);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 400);
});

test('F-18: некорректный Content-Length → 400', async () => {
  const r = await guardBodySize(streamRequest([bytes('{}')], { 'Content-Length': '-5' }), 32768);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 400);
});

test('корректный JSON после потокового чтения парсится', async () => {
  const r = await guardBodySize(streamRequest([bytes('{"text":"привет","voice":"nova"}')]), 1024);
  assert.equal(r.ok, true);
  const p = parseJsonBody<{ text: string }>(r.ok ? r.raw : '');
  assert.equal(p.ok, true);
  assert.equal(p.ok && p.body.text, 'привет');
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
