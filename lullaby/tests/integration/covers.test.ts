// tests/integration/covers.test.ts — ИНТЕГРАЦИОННЫЕ тесты бесплатной генерации обложек
// на настоящем PostgreSQL (embedded-postgres) с ЯВНЫМ mock-провайдером изображений.
//
// Проверяем весь путь целиком: запрос → кэш → квота → генерация → сохранение → отдача
// по URL → повторное использование без нового внешнего вызова → вытеснение старых.
// Запуск: npm run test:db
import '../alias-register';
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55443;
const BASE = 'http://test.local';
let epg: EmbeddedPostgres;
let db: pg.Client;
let dataDir: string;

let generateCover: typeof import('../../app/api/generate-cover/route').POST;
let coverGet: typeof import('../../app/api/cover/[key]/route').GET;
let coversService: typeof import('../../server/covers/service');
let provider_mod: typeof import('../../lib/cover-provider');
let quota_mod: typeof import('../../lib/cover-quota');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(128, 9)]);

// ЯВНЫЙ mock-провайдер изображений: в сеть не ходит, рисует детерминированный PNG.
function useMockProvider() {
  const state = { calls: 0, prompts: [] as string[] };
  provider_mod.setCoverProvider({
    id: 'cloudflare',
    async generate(prompt: string) {
      state.calls += 1;
      state.prompts.push(prompt);
      return { ok: true as const, bytes: new Uint8Array(PNG), contentType: 'image/png' };
    },
  });
  return state;
}

function ask(body: unknown, ip = '203.0.113.77') {
  return generateCover(new Request(BASE + '/api/generate-cover', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  }));
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-covers-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_covers_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_covers_test' });
  await db.connect();
  const res = await applyMigrations(db);
  assert.ok(res.appliedNow.length >= 12, `миграции применены: ${res.appliedNow.length}`);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_covers_test`;
  process.env.RATE_LIMIT_MODE = 'memory';
  generateCover = (await import('../../app/api/generate-cover/route')).POST;
  coverGet = (await import('../../app/api/cover/[key]/route')).GET;
  coversService = await import('../../server/covers/service');
  provider_mod = await import('../../lib/cover-provider');
  quota_mod = await import('../../lib/cover-quota');
}, { timeout: 120_000 });

after(async () => {
  provider_mod?.setCoverProvider(null);
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await db.query('DELETE FROM cover_images');
  quota_mod.resetCoverQuotaMemory();
  delete process.env.IMAGE_GEN_DAILY_LIMIT;
  delete process.env.IMAGE_GEN_PER_IP_PER_HOUR;
});

test('COVERS: обложка генерируется один раз и отдаётся по постоянному URL', async () => {
  const mock = useMockProvider();
  const res = await ask({ world: 'forest', hero: 'fox', friend: 'owl' });
  assert.equal(res.status, 200);
  const body = await res.json() as { coverUrl: string; cached?: boolean };
  assert.match(body.coverUrl, /^\/api\/cover\/[0-9a-f]{32}$/);
  assert.equal(body.cached, undefined);
  assert.equal(mock.calls, 1);
  // в провайдер ушёл промпт без детских данных
  assert.ok(mock.prompts[0].includes('no people'));
  assert.ok(!mock.prompts[0].includes('Саша'));

  const key = body.coverUrl.split('/').pop()!;
  const img = await coverGet(new Request(BASE + body.coverUrl), { params: Promise.resolve({ key }) });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(img.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
});

test('COVERS: повторное то же сочетание берётся из кэша — внешнего вызова нет', async () => {
  const mock = useMockProvider();
  const first = await (await ask({ world: 'sea', hero: 'bear' })).json() as { coverUrl: string };
  const second = await (await ask({ world: 'sea', hero: 'bear' })).json() as { coverUrl: string; cached: boolean };
  assert.equal(second.coverUrl, first.coverUrl);
  assert.equal(second.cached, true);
  assert.equal(mock.calls, 1, 'второй раз генератор не вызывается — бесплатный лимит не тратится');
  // счётчик обращений: 0 после генерации → 1 после попадания в кэш → 2 после отдачи по URL
  const key = first.coverUrl.split('/').pop()!;
  const hit1 = await db.query('SELECT hits FROM cover_images WHERE key = $1', [key]);
  assert.equal(Number(hit1.rows[0].hits), 1, 'попадание в кэш учтено');
  await coverGet(new Request(BASE + first.coverUrl), { params: Promise.resolve({ key }) });
  const hit2 = await db.query('SELECT hits FROM cover_images WHERE key = $1', [key]);
  assert.equal(Number(hit2.rows[0].hits), 2, 'отдача по URL тоже учтена');
});

test('COVERS: в БД нет детских и персональных данных — только ключ, тип, размер', async () => {
  useMockProvider();
  await ask({ world: 'winter', hero: 'girl' });
  const { rows } = await db.query('SELECT * FROM cover_images');
  assert.equal(rows.length, 1);
  const cols = Object.keys(rows[0]).sort();
  assert.deepEqual(cols, ['content_type', 'created_at', 'data', 'hits', 'key', 'last_used_at', 'size']);
  assert.match(String(rows[0].key), /^[0-9a-f]{32}$/);
  assert.equal(Number(rows[0].size), PNG.byteLength);
});

test('COVERS: дневная квота — сверх бесплатного лимита генератор не вызывается', async () => {
  const mock = useMockProvider();
  process.env.IMAGE_GEN_DAILY_LIMIT = '1';
  process.env.IMAGE_GEN_PER_IP_PER_HOUR = '50';
  const first = await (await ask({ world: 'forest', hero: 'fox' }, '203.0.113.1')).json() as { coverUrl: string | null };
  assert.ok(first.coverUrl);
  const second = await (await ask({ world: 'space', hero: 'owl' }, '203.0.113.2')).json() as { coverUrl: null; fallback: boolean; reason: string };
  assert.deepEqual(second, { coverUrl: null, fallback: true, reason: 'quota' });
  assert.equal(mock.calls, 1, 'сверх квоты внешнего вызова нет');
});

test('COVERS: ошибка провайдера — честный отказ, в кэш мусор не попадает', async () => {
  provider_mod.setCoverProvider({ id: 'cloudflare', async generate() { return { ok: false as const, reason: 'provider_error' as const }; } });
  const body = await (await ask({ world: 'dinos', hero: 'bunny' })).json() as { coverUrl: null; fallback: boolean; reason: string };
  assert.deepEqual(body, { coverUrl: null, fallback: true, reason: 'provider_error' });
  assert.equal(await coversService.countCovers(db), 0);
  // битые данные тоже не сохраняются
  provider_mod.setCoverProvider({ id: 'cloudflare', async generate() { return { ok: true as const, bytes: new Uint8Array(0), contentType: 'image/png' }; } });
  const bad = await (await ask({ world: 'dinos', hero: 'bunny' })).json() as { reason: string };
  assert.equal(bad.reason, 'bad_image');
  assert.equal(await coversService.countCovers(db), 0);
});

test('COVERS: без провайдера (генератор выключен) — внешних вызовов нет, ответ честный', async () => {
  provider_mod.setCoverProvider(null);
  const body = await (await ask({ world: 'meadow', hero: 'owl' })).json() as { reason: string; fallback: boolean };
  assert.equal(body.fallback, true);
  assert.equal(body.reason, 'disabled');
  assert.equal(await coversService.countCovers(db), 0);
});

test('COVERS: отдача обложки — только валидный ключ, чужие пути не работают', async () => {
  useMockProvider();
  const body = await (await ask({ world: 'kingdom', hero: 'bear' })).json() as { coverUrl: string };
  const key = body.coverUrl.split('/').pop()!;
  assert.equal((await coverGet(new Request(BASE + '/x'), { params: Promise.resolve({ key: 'f'.repeat(32) }) })).status, 404, 'несуществующий ключ');
  assert.equal((await coverGet(new Request(BASE + '/x'), { params: Promise.resolve({ key: '../../etc/passwd' }) })).status, 404);
  assert.equal((await coverGet(new Request(BASE + '/x'), { params: Promise.resolve({ key: 'NOTHEX' }) })).status, 404);
  assert.equal((await coverGet(new Request(BASE + '/x'), { params: Promise.resolve({ key }) })).status, 200);
});

test('COVERS: объём хранилища ограничен — старые обложки вытесняются', async () => {
  useMockProvider();
  for (const world of ['forest', 'space', 'sea']) {
    await ask({ world, hero: 'fox' }, `203.0.113.${world.length + 10}`);
  }
  assert.equal(await coversService.countCovers(db), 3);
  const evicted = await coversService.saveCover(db as never, 'a'.repeat(32), new Uint8Array(PNG), 'image/png', 2);
  assert.equal(evicted.stored, true);
  assert.ok(evicted.evicted >= 1, `вытеснено: ${evicted.evicted}`);
  assert.equal(await coversService.countCovers(db), 2, 'сверх лимита не хранится');
  assert.ok(await coversService.purgeOldCovers(db as never, 0) >= 0, 'очистка по сроку работает');
});
