import './alias-register'; // первым: резолвит '@/' в скомпилированных роутах
// tests/route-cover.test.ts — роут /api/generate-cover (вызов обработчика напрямую).
// Проверяем главное: пока владелец не включил генератор, роут НИЧЕГО не меняет —
// внешних вызовов нет, интерфейс получает честный fallback и показывает готовую
// обложку мира. Мусорные запросы отвергаются до любых обращений наружу.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetCoverQuotaMemory } from '../lib/cover-quota';
import { setCoverProvider, type CoverProvider } from '../lib/cover-provider';

const BASE = 'http://test.local';
let post: typeof import('../app/api/generate-cover/route').POST;
const saved = { ...process.env };

function ask(body: unknown, ip = '203.0.113.30') {
  return post(new Request(BASE + '/api/generate-cover', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
}

/** Явный mock-провайдер: наружу не ходит, считает вызовы. */
function mockProvider(result: Awaited<ReturnType<CoverProvider['generate']>>) {
  const state = { calls: 0, prompts: [] as string[] };
  const provider: CoverProvider = {
    id: 'cloudflare',
    async generate(prompt: string) { state.calls += 1; state.prompts.push(prompt); return result; },
  };
  return { provider, state };
}

beforeEach(async () => {
  process.env = { ...saved };
  delete process.env.DATABASE_URL;
  delete process.env.IMAGE_GEN_MODE;
  delete process.env.CF_ACCOUNT_ID;
  delete process.env.CF_AI_TOKEN;
  process.env.RATE_LIMIT_MODE = 'memory';
  resetCoverQuotaMemory();
  setCoverProvider(null);
  post = (await import('../app/api/generate-cover/route')).POST;
});

afterEach(() => { process.env = { ...saved }; setCoverProvider(null); });

test('COVER ROUTE: генератор выключен → честный fallback, готовая обложка остаётся', async () => {
  const res = await ask({ world: 'forest', hero: 'fox', friend: 'owl' });
  assert.equal(res.status, 200);
  const body = await res.json() as { coverUrl: null; fallback: boolean; reason: string };
  assert.deepEqual(body, { coverUrl: null, fallback: true, reason: 'disabled' });
});

test('COVER ROUTE: некорректные запросы отвергаются, генератор не затрагивается', async () => {
  const bad = await ask({ world: 'moon' });
  assert.equal(bad.status, 400);
  const badHero = await ask({ hero: 'fox' });
  assert.equal(badHero.status, 400);
  const notJson = await ask('это не json');
  assert.equal(notJson.status, 400);
  const arrayBody = await ask('[1,2,3]');
  assert.equal(arrayBody.status, 400);
  const huge = await ask({ world: 'forest', hero: 'x'.repeat(4000) });
  assert.equal(huge.status, 413, 'тело ограничено до разбора');
});

test('COVER ROUTE: включён, но БД не настроена → честный отказ хранения, без внешнего вызова', async () => {
  const { provider, state } = mockProvider({ ok: true, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' });
  setCoverProvider(provider);
  const res = await ask({ world: 'forest', hero: 'fox' });
  const body = await res.json() as { fallback: boolean; reason: string };
  assert.equal(body.fallback, true);
  assert.equal(body.reason, 'storage_unavailable', 'обложку негде хранить постоянным образом');
  assert.equal(state.calls, 0, 'провайдер не вызывается, если результат некуда сохранить');
});

test('COVER ROUTE: неизвестный герой отбрасывается, но мир принимается (промпт без детских данных)', async () => {
  const built = await import('../lib/cover-prompt');
  const p = built.buildCoverPrompt({ world: 'sea', hero: 'dragon', name: 'Саша', customTopic: 'про собаку' } as Record<string, unknown>);
  assert.ok(p);
  assert.ok(!p!.prompt.includes('Саша') && !p!.prompt.includes('собаку') && !p!.prompt.includes('dragon'));
});

test('COVER ROUTE: обложка сказки — только наш путь, подделка из localStorage отбрасывается', async () => {
  const { storyCover, safeGeneratedCover, worldCover } = await import('../lib/world-art');
  const good = '/api/cover/' + 'a'.repeat(32);
  assert.equal(safeGeneratedCover(good), good);
  assert.equal(storyCover({ coverUrl: good, world: 'forest' }), good);
  for (const evil of ['javascript:alert(1)', 'https://evil.example/x.jpg', 'data:image/svg+xml,<svg>', '/api/cover/../../secrets', '/api/cover/XYZ', '', null]) {
    assert.equal(safeGeneratedCover(evil as string), null, `должно быть отброшено: ${String(evil)}`);
    assert.equal(storyCover({ coverUrl: evil as string, world: 'forest' }), worldCover('forest'), 'остаётся готовая обложка мира');
  }
  assert.equal(storyCover({ world: 'meadow' }), '/worlds/meadow.jpg');
  assert.equal(storyCover({}), '/moon-garden.jpg');
});
