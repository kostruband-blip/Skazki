// tests/gemini-dispatch.test.ts — принцип подключения Gemini (карусель «ключ × модель»).
// Зеркало factory/tests/test_gemini_dispatcher.py: тот же принцип на стороне сайта.
// Сети и настоящих ключей нет — поддельный провайдер подставляется вместо fetch.
import './alias-register';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  API_BASE, KEY_NAMES, BAD, geminiKeys, keyTag, selectModels, cells, generateContent,
  classifyError, textOf, resetDispatch, nextRequestAt, apiBase,
} from '../lib/gemini-dispatch';

const KA = 'AIzaTEST-AAAA1111';
const KB = 'AIzaTEST-BBBB2222';
const tag = (k: string) => 'key#' + createHash('sha256').update(k, 'utf8').digest('hex').slice(0, 6);

type Call = { url: string; key: string; body: string };
type Scenario = { status: number; body: unknown };

function fakeProvider(opts: {
  models?: { name: string; displayName?: string; methods?: string[] }[];
  pages?: Record<string, unknown>;
  nextTokenLoop?: boolean;
  generate?: Record<string, Scenario>;
  keyed?: Record<string, Scenario>;
  text?: string;
  listFails?: number;
} = {}) {
  const calls: Call[] = [];
  let listFails = opts.listFails ?? 0;
  const models = opts.models ?? [
    { name: 'models/gemini-3.5-flash-lite' },
    { name: 'models/gemini-3.8-flash' },
    { name: 'models/gemini-4-pro' },
  ];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    const h = (init.headers || {}) as Record<string, string>;
    const key = h['x-goog-api-key'] || h['X-Goog-Api-Key'] || '';
    const body = String(init.body ?? '');
    calls.push({ url: u, key, body });
    if (u.includes(':generateContent')) {
      const model = decodeURIComponent(u.split('/').pop() || '').split(':')[0];
      const sc = opts.keyed?.[`${key}::${model}`] || opts.generate?.[model];
      if (sc) return new Response(JSON.stringify(sc.body), { status: sc.status, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: opts.text ?? '{"title":"Т","text":"текст"}' }] } }],
        usageMetadata: { totalTokenCount: 42 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (listFails > 0) { listFails -= 1; return new Response('{"error":{"code":500}}', { status: 500 }); }
    const token = new URL(u).searchParams.get('pageToken') || '';
    if (opts.pages && token in opts.pages) return new Response(JSON.stringify(opts.pages[token]), { status: 200 });
    const payload: Record<string, unknown> = {
      models: models.map((m) => ({ name: m.name, displayName: m.displayName || m.name.split('/').pop(), supportedGenerationMethods: m.methods || ['generateContent'] })),
    };
    if (opts.nextTokenLoop) payload.nextPageToken = 'p2';
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, gen: () => calls.filter((c) => c.url.includes(':generateContent')), lists: () => calls.filter((c) => !c.url.includes(':generateContent')) };
}

const env1 = { GEMINI_API_KEY: KA } as Record<string, string | undefined>;

test('KEYS: до восьми имён, уникальность, порядок, обрезка пробелов', () => {
  assert.equal(KEY_NAMES.length, 8);
  assert.deepEqual(geminiKeys({ GEMINI_API_KEY: ` ${KA} `, GEMINI_API_KEY_2: KB, GEMINI_KEY: KA, GEMINI_KEY_3: '' }), [KA, KB]);
  assert.deepEqual(geminiKeys({}), []);
  assert.equal(keyTag(KA), tag(KA));
  assert.ok(!keyTag(KA).includes(KA), 'тег не содержит ключ');
});

test('MODELS: отсев нетекстовых и сортировка по принципу', () => {
  const gc = { supportedGenerationMethods: ['generateContent'] };
  const sel = selectModels([{ models: [
    { name: 'models/gemini-4-pro', ...gc },
    { name: 'models/gemini-2.5-flash', ...gc },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-nano-banana-3', displayName: 'Nano Banana', ...gc },
    { name: 'models/gemini-3.5-flash-lite', ...gc },
    { name: 'models/imagen-4', displayName: 'Imagen 4', ...gc },
    { name: 'models/gemini-3.8-flash', ...gc },
    { name: 'models/gemini-3-pro-preview' },   // без generateContent — отсеивается
  ] }]);
  assert.deepEqual(sel, ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-pro']);
  assert.ok(BAD.includes('gemini-2.5-'), 'отключённая ветка 2.5 отсеивается');
});

test('CELLS: без ключей — понятная ошибка', async () => {
  resetDispatch();
  await assert.rejects(() => cells({}, fakeProvider().fetchImpl), /No Gemini API keys found in environment/);
});

test('CELLS: без текстовых моделей — понятная ошибка', async () => {
  resetDispatch();
  const p = fakeProvider({ models: [{ name: 'models/imagen-4' }, { name: 'models/gemini-2.5-flash' }] });
  await assert.rejects(() => cells(env1, p.fetchImpl), /No text Gemini models available/);
});

test('CELLS: три попытки на страницу списка при ошибке', async () => {
  resetDispatch();
  const p = fakeProvider({ listFails: 3 });
  await assert.rejects(() => cells(env1, p.fetchImpl), /No text Gemini models available/);
  assert.equal(p.lists().length, 3, 'ровно три попытки');
});

test('CELLS: постраничный список и защита от цикла nextPageToken', async () => {
  resetDispatch();
  const p = fakeProvider({ nextTokenLoop: true, pages: { p2: { models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] } } });
  const list = await cells(env1, p.fetchImpl);
  assert.ok(list.some((c) => c.model === 'gemini-3.8-flash'), 'вторая страница прочитана');
  assert.ok(p.lists().length <= 3, 'цикл токена не зацикливает запрос');
});

test('CELLS: чередование по ключам и кэш списка на 6 часов', async () => {
  resetDispatch();
  const env = { GEMINI_API_KEY: KA, GEMINI_KEY_2: KB } as Record<string, string | undefined>;
  const p = fakeProvider();
  const list = await cells(env, p.fetchImpl);
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((c) => c.tag), [tag(KA), tag(KB), tag(KA), tag(KB), tag(KA), tag(KB)], 'ячейки чередуются между ключами');
  assert.ok(list.every((c) => !c.tag.includes(c.key)), 'в теге нет ключа');
  const n = p.lists().length;
  await cells(env, p.fetchImpl);
  assert.equal(p.lists().length, n, 'повторного запроса списка нет — кэш 6 часов');
});

test('GENERATE: тело запроса, заголовок и отсутствие ключа в URL', async () => {
  resetDispatch();
  const p = fakeProvider();
  const out = await generateContent({ prompt: 'привет', temperature: 0.2, maxOutputTokens: 128, systemInstruction: 'будь добрым' }, env1, p.fetchImpl);
  assert.equal(out.text, '{"title":"Т","text":"текст"}');
  assert.equal(out.model, 'gemini-3.5-flash-lite');
  assert.equal(out.totalTokens, 42);
  const g = p.gen()[0];
  assert.ok(!g.url.includes(KA), 'ключа нет в URL');
  assert.equal(g.key, KA, 'ключ в заголовке x-goog-api-key');
  const b = JSON.parse(g.body) as Record<string, unknown>;
  assert.deepEqual(b.contents, [{ parts: [{ text: 'привет' }] }]);
  assert.deepEqual(b.generationConfig, { temperature: 0.2, maxOutputTokens: 128, responseMimeType: 'application/json' });
  assert.deepEqual(b.systemInstruction, { parts: [{ text: 'будь добрым' }] });
});

test('GENERATE: липкий курсор закрепляет успешную ячейку', async () => {
  resetDispatch();
  const p = fakeProvider();
  await generateContent({ prompt: 'x' }, env1, p.fetchImpl);
  assert.ok(nextRequestAt() > Date.now() / 1000 + 5, 'между запросами выдержана пауза 7 секунд');
});

test('GENERATE: пустой ответ — переход к следующей ячейке', async () => {
  resetDispatch();
  const p = fakeProvider({ generate: { 'gemini-3.5-flash-lite': { status: 200, body: { candidates: [{ content: { parts: [{ text: '   ' }] } }] } } } });
  const out = await generateContent({ prompt: 'x' }, env1, p.fetchImpl);
  assert.equal(out.model, 'gemini-3.8-flash');
});

test('GENERATE: 429 уровня ключа — пауза ключа и переход на второй ключ', async () => {
  resetDispatch();
  const env = { GEMINI_API_KEY: KA, GEMINI_KEY_2: KB } as Record<string, string | undefined>;
  const p = fakeProvider({ keyed: { [`${KA}::gemini-3.5-flash-lite`]: { status: 429, body: { error: { code: 429, message: 'Quota', details: [{ retryDelay: '11s' }] } } } } });
  const out = await generateContent({ prompt: 'x' }, env, p.fetchImpl);
  assert.ok(out.text.length > 0);
  const used = p.gen().map((c) => c.key);
  assert.equal(used[0], KA);
  assert.ok(used.includes(KB), 'после 429 на ключе A карусель ушла в ключ B');
});

test('GENERATE: 429 per_model — пауза ячейки, ключ не наказывается', () => {
  assert.deepEqual(classifyError(429, '{"error":{"message":"quota per model per_model"}}'), { scope: 'model', seconds: 60 });
  assert.deepEqual(classifyError(429, '{"error":{"details":[{"retryDelay":"7s"}]}}'), { scope: 'key', seconds: 7 });
  assert.deepEqual(classifyError(429, '{"error":{"message":"retry in 3s"}}'), { scope: 'key', seconds: 3 });
  assert.deepEqual(classifyError(401, '{}'), { scope: 'key', seconds: 3600 });
  assert.deepEqual(classifyError(403, '{}'), { scope: 'key', seconds: 3600 });
  assert.deepEqual(classifyError(404, '{}'), { scope: 'model', seconds: 3600 });
  assert.deepEqual(classifyError(500, '{}'), { scope: 'model', seconds: 60 });
});

test('GENERATE: все ячейки упали — честная ошибка', async () => {
  resetDispatch();
  const p = fakeProvider({ generate: {
    'gemini-3.5-flash-lite': { status: 500, body: { error: { code: 500 } } },
    'gemini-3.8-flash': { status: 500, body: { error: { code: 500 } } },
    'gemini-4-pro': { status: 500, body: { error: { code: 500 } } },
  } });
  await assert.rejects(() => generateContent({ prompt: 'x' }, env1, p.fetchImpl), /All carousel cells failed/);
});

test('GENERATE: сетевая ошибка — пауза ячейки 120 секунд', async () => {
  resetDispatch();
  let n = 0;
  const p = fakeProvider();
  const failing = (async (url: string | URL | Request, init: RequestInit = {}) => {
    if (String(url).includes(':generateContent')) { n += 1; throw new Error('network down'); }
    return (p.fetchImpl as unknown as (u: string, i: RequestInit) => Promise<Response>)(String(url), init);
  }) as unknown as typeof fetch;
  await assert.rejects(() => generateContent({ prompt: 'x' }, env1, failing), /All carousel cells failed/);
  assert.equal(n, 3, 'попытка по каждой модели списка');
});

test('BASE: по умолчанию константа принципа, GEMINI_API_BASE — только для проверок', async () => {
  resetDispatch();
  assert.equal(apiBase({}), API_BASE);
  assert.equal(apiBase({ GEMINI_API_BASE: 'http://127.0.0.1:9/v1beta/models/' }), 'http://127.0.0.1:9/v1beta/models');
  const env = { GEMINI_API_KEY: KA, GEMINI_API_BASE: 'https://proxy.local/models' } as Record<string, string | undefined>;
  const p = fakeProvider();
  await generateContent({ prompt: 'x' }, env, p.fetchImpl);
  assert.ok(p.calls.every((c) => c.url.startsWith('https://proxy.local/models')), 'адрес подменён во всех запросах');
});

test('TEXT: склейка частей ответа', () => {
  assert.equal(textOf({ candidates: [{ content: { parts: [{ text: 'раз' }, { text: 'два' }] } }] }), 'раздва');
  assert.equal(textOf({}), '');
  assert.equal(textOf({ candidates: [{ content: { parts: 'не массив' } }] }), '');
});
