// tests/integration/library.test.ts — ИНТЕГРАЦИОННЫЕ тесты облачной библиотеки (PR-05).
// MASTER §4: синхронизация без потерь/дублей, изоляция семей, аудио-хранилище,
// повторное использование озвучки, удаление сказки.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55436;
let epg: EmbeddedPostgres;
let dataDir: string;
let storageDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let syncImport: typeof import('../../app/api/v1/sync/import/route').POST;
let storiesList: typeof import('../../app/api/v1/stories/route').GET;
let storyById: typeof import('../../app/api/v1/stories/[id]/route');
let position: typeof import('../../app/api/v1/stories/[id]/position/route');
let audioRoute: typeof import('../../app/api/v1/stories/[id]/audio/route');
let audioStream: typeof import('../../app/api/v1/stories/[id]/audio/[assetId]/route').GET;
let favoritesRoute: typeof import('../../app/api/v1/favorites/route');

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function makeUser(email: string): Promise<{ cookie: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
      body: JSON.stringify({ email, password: 'correct-horse-1' }),
    }),
  );
  assert.equal(res.status, 201);
  return { cookie: cookiesOf(res) };
}

function authed(handler: (r: Request) => Promise<Response>, method: string, cookie: string, body?: unknown) {
  return handler(
    new Request(BASE + '/x', {
      method,
      headers: { 'content-type': 'application/json', cookie, 'x-forwarded-for': '203.0.113.20' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

// минимальный валидный MP3 (ID3-заголовок + рамка) для тестов сохранения
const fakeMp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 0x11)]);

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-lib-test-'));
  storageDir = mkdtempSync(path.join(tmpdir(), 'lullaby-lib-storage-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_lib_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_lib_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_lib_test`;
  process.env.STORAGE_DIR = storageDir;
  const m = await import('../../server/auth/mailer');
  m.setMailer(new m.TestMailer());
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  syncImport = (await import('../../app/api/v1/sync/import/route')).POST;
  storiesList = (await import('../../app/api/v1/stories/route')).GET;
  storyById = await import('../../app/api/v1/stories/[id]/route');
  position = await import('../../app/api/v1/stories/[id]/position/route');
  audioRoute = await import('../../app/api/v1/stories/[id]/audio/route');
  audioStream = (await import('../../app/api/v1/stories/[id]/audio/[assetId]/route')).GET;
  favoritesRoute = await import('../../app/api/v1/favorites/route');
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(storageDir, { recursive: true, force: true });
});

const sampleStory = (clientId: string) => ({
  client_id: clientId,
  title: 'Сказка про звёзды',
  text: 'Жил-был маленький звёздочёт…',
  language: 'ru',
  age_group: '4-5',
  topic: 'kind',
});

test('SYNC: импорт создаёт сказки; повторный импорт идемпотентен (нет дублей/потерь)', async () => {
  const { cookie } = await makeUser('sync-a@test.local');
  const first = await authed(syncImport, 'POST', cookie, {
    stories: [sampleStory('c-1'), sampleStory('c-2')],
    positions: [{ client_id: 'c-1', position_sec: 42, finished: false }],
    favorites: [{ client_id: 'c-1' }],
  });
  assert.equal(first.status, 200);
  const fb = await first.json();
  assert.equal(fb.stories.length, 2);
  assert.ok(fb.stories.every((s: { created: boolean }) => s.created));
  // повторный импорт с изменённым заголовком
  const again = await authed(syncImport, 'POST', cookie, {
    stories: [{ ...sampleStory('c-1'), title: 'Сказка про звёзды (новая)' }],
    positions: [{ client_id: 'c-1', position_sec: 100, finished: true }],
  });
  const ab = await again.json();
  assert.ok(ab.stories.every((s: { created: boolean }) => !s.created), 'повторный импорт не должен создавать дубликаты');
  const list = await authed(storiesList, 'GET', cookie);
  const stories = (await list.json()).stories as Array<{ id: string; client_id: string; title: string }>;
  assert.equal(stories.length, 2, 'сказки не должны дублироваться');
  const updated = stories.find((s) => s.client_id === 'c-1');
  assert.equal(updated?.title, 'Сказка про звёзды (новая)', 'конфликт решается обновлением');
});

test('SYNC (изоляция): импорт семьи B не виден семье A; чужая сказка → 404', async () => {
  const a = await makeUser('sync-iso-a@test.local');
  const b = await makeUser('sync-iso-b@test.local');
  const r = await authed(syncImport, 'POST', b.cookie, { stories: [sampleStory('b-1')] });
  const bId = (await r.json()).stories[0].id;
  const listA = await authed(storiesList, 'GET', a.cookie);
  assert.deepEqual((await listA.json()).stories, [], 'A не должна видеть сказки B');
  const getA = await authed((req) => storyById.GET(req, { params: Promise.resolve({ id: bId }) }), 'GET', a.cookie);
  assert.equal(getA.status, 404);
  const delA = await authed((req) => storyById.DELETE(req, { params: Promise.resolve({ id: bId }) }), 'DELETE', a.cookie);
  assert.equal(delA.status, 404, 'A не должна удалять сказки B');
  // позиция чужой сказки тоже 404
  const posA = await authed((req) => position.PUT(req, { params: Promise.resolve({ id: bId }) }), 'PUT', a.cookie, { position_sec: 5 });
  assert.equal(posA.status, 404);
});

test('POSITION: сохранение/чтение позиции; невалидные значения отклоняются', async () => {
  const { cookie } = await makeUser('pos-a@test.local');
  const r = await authed(syncImport, 'POST', cookie, { stories: [sampleStory('p-1')] });
  const id = (await r.json()).stories[0].id;
  const put = await authed((req) => position.PUT(req, { params: Promise.resolve({ id }) }), 'PUT', cookie, { position_sec: 55, finished: false });
  assert.equal(put.status, 200);
  const get = await authed((req) => position.GET(req, { params: Promise.resolve({ id }) }), 'GET', cookie);
  const body = await get.json();
  assert.equal(body.position_sec, 55);
  const bad = await authed((req) => position.PUT(req, { params: Promise.resolve({ id }) }), 'PUT', cookie, { position_sec: -1 });
  assert.equal(bad.status, 404, 'отрицательная позиция не принимается');
});

test('AUDIO: сохранение MP3, повторное использование по params_hash, отдача, изоляция', async () => {
  const a = await makeUser('audio-a@test.local');
  const b = await makeUser('audio-b@test.local');
  const r = await authed(syncImport, 'POST', a.cookie, { stories: [sampleStory('au-1')] });
  const id = (await r.json()).stories[0].id;
  const upload = () => authed((req) => audioRoute.POST(req, { params: Promise.resolve({ id }) }), 'POST', a.cookie, {
    data_base64: fakeMp3.toString('base64'),
    voice: 'nova', language: 'ru', speed: 1,
  });
  const first = await upload();
  assert.equal(first.status, 201);
  const fBody = await first.json();
  assert.equal(fBody.reused, false);
  // повторная загрузка тех же параметров → reused, без дубля
  const second = await upload();
  assert.equal(second.status, 200);
  assert.equal((await second.json()).reused, true);
  const list = await authed((req) => audioRoute.GET(req, { params: Promise.resolve({ id }) }), 'GET', a.cookie);
  const audio = (await list.json()).audio as Array<{ id: string }>;
  assert.equal(audio.length, 1, 'дубликатов аудио быть не должно');
  // отдача потока
  const stream = await authed((req) => audioStream(req, { params: Promise.resolve({ id, assetId: audio[0].id }) }), 'GET', a.cookie);
  assert.equal(stream.status, 200);
  assert.equal(stream.headers.get('content-type'), 'audio/mpeg');
  const bytes = Buffer.from(await stream.arrayBuffer());
  assert.ok(bytes.equals(fakeMp3), 'байты должны совпадать');
  // изоляция: B не может получить аудио A
  const forbidden = await authed((req) => audioStream(req, { params: Promise.resolve({ id, assetId: audio[0].id }) }), 'GET', b.cookie);
  assert.equal(forbidden.status, 404, 'чужое аудио недоступно (404)');
  // невалидные данные
  const notMp3 = await authed((req) => audioRoute.POST(req, { params: Promise.resolve({ id }) }), 'POST', a.cookie, {
    data_base64: Buffer.from('не mp3 вовсе').toString('base64'), voice: 'nova', language: 'ru', speed: 1,
  });
  assert.equal(notMp3.status, 400, 'не-MP3 должен отклоняться');
});

test('FAVORITES: добавление/удаление; изоляция профилей и семей', async () => {
  const a = await makeUser('fav-a@test.local');
  const r = await authed(syncImport, 'POST', a.cookie, { stories: [sampleStory('f-1')] });
  const id = (await r.json()).stories[0].id;
  const child = await authed((req) => import('../../app/api/v1/family/children/route').then((m) => m.POST(req)), 'POST', a.cookie, { age_group: '4-5' });
  const childId = (await child.json()).child.id;
  const add = await authed(favoritesRoute.POST, 'POST', a.cookie, { story_id: id, child_profile_id: childId });
  assert.equal(add.status, 200);
  assert.equal((await add.json()).status, 'added');
  const list = await (await favoritesRoute.GET(new Request(`${BASE}/api/v1/favorites?child_profile_id=${childId}`, { headers: { cookie: a.cookie } }))).json();
  assert.deepEqual(list.story_ids, [id]);
  const remove = await authed(favoritesRoute.POST, 'POST', a.cookie, { story_id: id, child_profile_id: childId });
  assert.equal((await remove.json()).status, 'removed');
  // чужая сказка в избранное не попадает
  const b = await makeUser('fav-b@test.local');
  const bImport = await authed(syncImport, 'POST', b.cookie, { stories: [sampleStory('f-b')] });
  const bId = (await bImport.json()).stories[0].id;
  const cross = await authed(favoritesRoute.POST, 'POST', a.cookie, { story_id: bId, child_profile_id: childId });
  assert.equal(cross.status, 404, 'чужая сказка не может попасть в избранное');
});

test('DELETE: удаление сказки убирает аудио/избранное/позиции; повторно → 404', async () => {
  const { cookie } = await makeUser('del-s@test.local');
  const r = await authed(syncImport, 'POST', cookie, { stories: [sampleStory('d-1')], positions: [{ client_id: 'd-1', position_sec: 10 }] });
  const id = (await r.json()).stories[0].id;
  await authed((req) => audioRoute.POST(req, { params: Promise.resolve({ id }) }), 'POST', cookie, {
    data_base64: fakeMp3.toString('base64'), voice: 'nova', language: 'ru', speed: 1,
  });
  const del = await authed((req) => storyById.DELETE(req, { params: Promise.resolve({ id }) }), 'DELETE', cookie);
  assert.equal(del.status, 200);
  const again = await authed((req) => storyById.DELETE(req, { params: Promise.resolve({ id }) }), 'DELETE', cookie);
  assert.equal(again.status, 404);
  const audioGone = await db.query(`SELECT count(*)::int AS n FROM audio_assets WHERE story_id = $1`, [id]);
  assert.equal(audioGone.rows[0].n, 0, 'аудио должно удалиться');
  const posGone = await db.query(`SELECT count(*)::int AS n FROM playback_position WHERE story_id = $1`, [id]);
  assert.equal(posGone.rows[0].n, 0, 'позиции должны удалиться');
  const list = await authed(storiesList, 'GET', cookie);
  assert.deepEqual((await list.json()).stories, [], 'удалённая сказка не должна показываться');
});
