// tests/cover-provider.test.ts — выбор провайдера и разбор ответа (без сети: fetch — явный mock).
// Требование владельца: только бесплатная генерация, без карты. По умолчанию генератор
// ВЫКЛЮЧЕН — внешних вызовов нет и в интерфейсе остаются готовые обложки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coverProviderMode, cloudflareConfigured, imageGenEnabled, resolveCoverProvider,
  createCloudflareProvider, decodeImageResponse, CLOUDFLARE_MODEL, COVER_MAX_BYTES,
} from '../lib/cover-provider';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 3)]);

function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

test('COVER: по умолчанию генератор выключен — провайдера нет, внешних вызовов нет', async () => {
  assert.equal(coverProviderMode({}), 'off');
  assert.equal(imageGenEnabled({}), false);
  assert.equal(resolveCoverProvider({}), null);
  // режим включён, но ключей нет — тоже выключено (нет «полунастроенного» состояния)
  assert.equal(resolveCoverProvider({ IMAGE_GEN_MODE: 'cloudflare' }), null);
  assert.equal(cloudflareConfigured({ CF_ACCOUNT_ID: 'a' }), false);
  assert.equal(resolveCoverProvider({ IMAGE_GEN_MODE: 'cloudflare', CF_ACCOUNT_ID: 'a' }), null);
  assert.equal(imageGenEnabled({ IMAGE_GEN_MODE: 'cloudflare', CF_ACCOUNT_ID: 'a', CF_AI_TOKEN: 't' }), true);
  assert.equal(coverProviderMode({ IMAGE_GEN_MODE: 'что-то ещё' }), 'off');
});

test('COVER: успешная генерация (JSON с base64) — бесплатный тариф, токен только в заголовке', async () => {
  const { fetchImpl, calls } = mockFetch(() => new Response(JSON.stringify({ result: { image: PNG.toString('base64') } }), { status: 200, headers: { 'content-type': 'application/json' } }));
  const provider = createCloudflareProvider('acc-1', 'secret-token', { fetchImpl });
  const res = await provider.generate('test prompt');
  assert.ok(res.ok);
  assert.equal((res as { contentType: string }).contentType, 'image/png');
  assert.ok((res as { bytes: Uint8Array }).bytes.byteLength > 0);
  assert.equal(calls.length, 1, 'ровно один внешний вызов, без повторов');
  assert.ok(calls[0].url.includes(CLOUDFLARE_MODEL), 'используется бесплатная модель flux-1-schnell');
  assert.ok(calls[0].url.includes('/accounts/acc-1/'), 'Account ID в пути');
  assert.ok(!calls[0].url.includes('secret-token'), 'токен НЕ попадает в URL');
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer secret-token');
  const body = JSON.parse(String(calls[0].init.body)) as { prompt: string; steps: number };
  assert.equal(body.steps, 4, 'экономный бесплатный режим (4 шага)');
});

test('COVER: успешная генерация (бинарный ответ image/jpeg)', async () => {
  const { fetchImpl } = mockFetch(() => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }));
  const res = await createCloudflareProvider('acc', 'tok', { fetchImpl }).generate('p');
  assert.ok(res.ok);
  assert.equal((res as { contentType: string }).contentType, 'image/jpeg');
});

test('COVER: ошибки провайдера возвращаются явно, а не «успехом»', async () => {
  const cases: [string, () => Response | never][] = [
    ['provider_error', () => new Response('nope', { status: 500 })],
    ['bad_image', () => new Response('', { status: 200, headers: { 'content-type': 'image/jpeg' } })],
    ['bad_image', () => new Response('{"result":{}}', { status: 200, headers: { 'content-type': 'application/json' } })],
    ['bad_image', () => new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['provider_error', () => { throw new Error('network down'); }],
  ];
  for (const [expected, handler] of cases) {
    const { fetchImpl } = mockFetch(handler as () => Response);
    const res = await createCloudflareProvider('acc', 'tok', { fetchImpl }).generate('p');
    assert.equal(res.ok, false);
    assert.equal((res as { reason: string }).reason, expected);
  }
});

test('COVER: таймаут провайдера — отдельная причина', async () => {
  const { fetchImpl } = mockFetch(() => { const e = new Error('aborted'); e.name = 'TimeoutError'; throw e; });
  const res = await createCloudflareProvider('acc', 'tok', { fetchImpl }).generate('p');
  assert.equal(res.ok, false);
  assert.equal((res as { reason: string }).reason, 'timeout');
});

test('COVER: без ключей провайдер не настроен и ничего не вызывает', async () => {
  const { fetchImpl, calls } = mockFetch(() => new Response('x'));
  const res = await createCloudflareProvider('', '', { fetchImpl }).generate('p');
  assert.deepEqual(res, { ok: false, reason: 'not_configured' });
  assert.equal(calls.length, 0);
});

test('COVER: слишком большой и подозрительный ответ отвергаются', () => {
  const huge = new Uint8Array(COVER_MAX_BYTES + 1);
  assert.deepEqual(decodeImageResponse('image/jpeg', huge), { ok: false, reason: 'bad_image' });
  // HTML вместо картинки с «правильным» заголовком — не картинка по сигнатуре
  const fake = new TextEncoder().encode('<html>hello</html>');
  assert.deepEqual(decodeImageResponse('application/json', fake), { ok: false, reason: 'bad_image' });
  // неизвестный content-type без валидного base64 — отказ
  assert.deepEqual(decodeImageResponse('application/octet-stream', new TextEncoder().encode('zzz')), { ok: false, reason: 'bad_image' });
});
