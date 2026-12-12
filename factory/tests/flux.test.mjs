import test from 'node:test';
import assert from 'node:assert/strict';
import { cfFromEnv, buildFluxBody, parseFluxImage, generateImage } from '../flux.mjs';

test('cfFromEnv: бросает без переменных и принимает полный набор', () => {
  assert.throws(() => cfFromEnv({}), /CLOUDFLARE_ACCOUNT_ID/);
  const v = cfFromEnv({ CLOUDFLARE_ACCOUNT_ID: ' acc123 ', CLOUDFLARE_API_TOKEN: 'tok' });
  assert.deepEqual(v, { accountId: 'acc123', token: 'tok' });
});

test('buildFluxBody: только {prompt} (схема CF не принимает width/height/num_steps/guidance)', () => {
  const b = buildFluxBody('x'.repeat(7000), { seed: 42 });
  assert.deepEqual(Object.keys(b), ['prompt']);
  assert.equal(b.prompt.length, 6000);
});

test('parseFluxImage: бинарный ответ image/*', async () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const res = new Response(bytes, { headers: { 'content-type': 'image/png' } });
  const out = await parseFluxImage(res);
  assert.deepEqual([...out], [...bytes]);
});

test('parseFluxImage: JSON-вариант {result:{image:base64}}', async () => {
  const bytes = Buffer.from('hello-image');
  const res = new Response(
    JSON.stringify({ result: { image: bytes.toString('base64') } }),
    { headers: { 'content-type': 'application/json' } }
  );
  const out = await parseFluxImage(res);
  assert.deepEqual([...out], [...bytes]);
});

test('parseFluxImage: нечитаемый ответ → ошибка с HTTP-кодом', async () => {
  const res = new Response('<html>oops</html>', {
    status: 500,
    headers: { 'content-type': 'text/html' }
  });
  await assert.rejects(() => parseFluxImage(res), /HTTP 500/);
});

test('generateImage: успех с бинарным ответом', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
      headers: { 'content-type': 'image/png' }
    });
  };
  const buf = await generateImage('сцена', {
    env: { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' },
    fetchImpl,
    sleepImpl: async () => {}
  });
  assert.equal(buf.length, 4);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /accounts\/acc\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.prompt, 'сцена');
});

test('generateImage: 429 → повтор → успех', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    if (n === 1) return new Response('slow down', { status: 429 });
    return new Response(Buffer.from([0x89, 0x50]), { headers: { 'content-type': 'image/png' } });
  };
  const buf = await generateImage('сцена', {
    env: { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' },
    fetchImpl,
    sleepImpl: async () => {}
  });
  assert.equal(buf.length, 2);
  assert.equal(n, 2);
});

test('generateImage: 429 с дневным лимитом → QUOTA_EXHAUSTED сразу, без повторов', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    return new Response('You exceeded your current quota, limit: 0 neurons', { status: 429 });
  };
  await assert.rejects(
    () =>
      generateImage('сцена', {
        env: { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' },
        fetchImpl,
        sleepImpl: async () => {}
      }),
    /QUOTA_EXHAUSTED/
  );
  assert.equal(n, 1);
});

test('generateImage: ошибка авторизации — без повторов, понятный текст', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    return new Response(JSON.stringify({ errors: [{ message: 'invalid token' }] }), {
      status: 401,
      headers: { 'content-type': 'application/json' }
    });
  };
  await assert.rejects(
    () =>
      generateImage('сцена', {
        env: { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' },
        fetchImpl,
        sleepImpl: async () => {}
      }),
    /HTTP 401.*invalid token/s
  );
  assert.equal(n, 1);
});

test('generateImage: нет секретов → сразу ошибка с подсказкой', async () => {
  await assert.rejects(() => generateImage('x', { env: {} }), /Secrets/);
});
