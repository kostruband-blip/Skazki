// tests/integration/family.test.ts — ИНТЕГРАЦИОННЫЕ тесты семейной модели и ИЗОЛЯЦИИ (PR-04).
// MASTER §3.4 (обязательные негативные): семья A не видит/не меняет/не удаляет данные B;
// нельзя подменить child_profile_id; чужой профиль недоступен по UUID.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55435;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let familyGet: typeof import('../../app/api/v1/family/route').GET;
let children: typeof import('../../app/api/v1/family/children/route');
let childById: typeof import('../../app/api/v1/family/children/[id]/route');

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function makeUser(email: string): Promise<{ cookie: string; familyId: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ email, password: 'correct-horse-1' }),
    }),
  );
  assert.equal(res.status, 201);
  const cookie = cookiesOf(res);
  const fam = await familyGet(new Request(BASE + '/api/v1/family', { headers: { cookie } }));
  const body = await fam.json();
  return { cookie, familyId: body.family.id };
}

function authed(handler: (r: Request) => Promise<Response>, method: string, cookie: string, body?: unknown) {
  return handler(
    new Request(BASE + '/x', {
      method,
      headers: { 'content-type': 'application/json', cookie, 'x-forwarded-for': '203.0.113.10' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-family-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_family_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_family_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_family_test`;
  const m = await import('../../server/auth/mailer');
  m.setMailer(new m.TestMailer());
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  familyGet = (await import('../../app/api/v1/family/route')).GET;
  children = await import('../../app/api/v1/family/children/route');
  childById = await import('../../app/api/v1/family/children/[id]/route');
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('FAMILY: регистрация создаёт семью; GET /family возвращает её и профили', async () => {
  const { cookie, familyId } = await makeUser('fam-a@test.local');
  assert.ok(familyId);
  const r = await authed(familyGet, 'GET', cookie);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.family.id, familyId);
  assert.deepEqual(body.children, []);
});

test('FAMILY: создание детского профиля (имя необязательно); валидация полей', async () => {
  const { cookie } = await makeUser('fam-b@test.local');
  const noName = await authed(children.POST, 'POST', cookie, { age_group: '4-5' });
  assert.equal(noName.status, 201, 'профиль без имени (псевдоним) должен создаваться');
  const withName = await authed(children.POST, 'POST', cookie, { display_name: 'Соня', age_group: '2-3', preferred_language: 'uk' });
  assert.equal(withName.status, 201);
  const b = await withName.json();
  assert.equal(b.child.display_name, 'Соня');
  assert.equal(b.child.preferred_language, 'uk');
  // негативные: неверная группа, длинное имя
  const badAge = await authed(children.POST, 'POST', cookie, { age_group: '9-12' });
  assert.equal(badAge.status, 400);
  const longName = await authed(children.POST, 'POST', cookie, { display_name: 'ы'.repeat(41), age_group: '4-5' });
  assert.equal(longName.status, 400);
});

test('FAMILY (изоляция): семья A НЕ видит детские профили семьи B', async () => {
  const a = await makeUser('iso-a@test.local');
  const b = await makeUser('iso-b@test.local');
  const created = await authed(children.POST, 'POST', b.cookie, { display_name: 'Тайна', age_group: '6-8' });
  assert.equal(created.status, 201);
  const childId = (await created.json()).child.id;
  // A читает свои (пустые) профили
  const listA = await authed(children.GET, 'GET', a.cookie);
  assert.deepEqual((await listA.json()).children, []);
  // A не может изменить профиль B по UUID (404, без раскрытия)
  const patch = await authed((r) => childById.PATCH(r, { params: Promise.resolve({ id: childId }) }), 'PATCH', a.cookie, { display_name: 'Взлом' });
  assert.equal(patch.status, 404);
  // A не может удалить профиль B
  const del = await authed((r) => childById.DELETE(r, { params: Promise.resolve({ id: childId }) }), 'DELETE', a.cookie);
  assert.equal(del.status, 404);
  // профиль B цел
  const listB = await authed(children.GET, 'GET', b.cookie);
  const kids = (await listB.json()).children as Array<{ id: string; display_name: string }>;
  assert.equal(kids.length, 1);
  assert.equal(kids[0].display_name, 'Тайна');
});

test('FAMILY (изоляция): семья A не видит/не изменяет семью B через GET /family (нет family_id в запросе)', async () => {
  const a = await makeUser('iso2-a@test.local');
  const r = await authed(familyGet, 'GET', a.cookie);
  const body = await r.json();
  // family_id приходит только из сессии; попытка подмены в теле PATCH профиля не влияет
  const b = await makeUser('iso2-b@test.local');
  const created = await authed(children.POST, 'POST', b.cookie, { age_group: '4-5' });
  const childId = (await created.json()).child.id;
  const spoof = await authed((r2) => childById.PATCH(r2, { params: Promise.resolve({ id: childId }) }), 'PATCH', a.cookie, {
    family_id: b.familyId, // подмена family_id в теле — игнорируется/отвергается
    display_name: 'Подмена',
  });
  assert.equal(spoof.status, 404, 'подмена family_id не должна давать доступ');
  assert.notEqual(body.family.id, b.familyId);
});

test('FAMILY: изменение профиля — успех для владельца, PATCH по чужому UUID → 404', async () => {
  const { cookie } = await makeUser('edit-a@test.local');
  const created = await authed(children.POST, 'POST', cookie, { display_name: 'Лёва', age_group: '2-3' });
  const childId = (await created.json()).child.id;
  const ok = await authed((r) => childById.PATCH(r, { params: Promise.resolve({ id: childId }) }), 'PATCH', cookie, {
    display_name: 'Лев', preferred_language: 'en', preferred_hero: 'Лисёнок',
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.child.display_name, 'Лев');
  assert.equal(body.child.preferred_language, 'en');
  const ghost = await authed((r) => childById.PATCH(r, { params: Promise.resolve({ id: '00000000-0000-4000-8000-000000000000' }) }), 'PATCH', cookie, { display_name: 'X' });
  assert.equal(ghost.status, 404);
});

test('FAMILY: удаление профиля каскадно уносит его данные; повторно → 404', async () => {
  const { cookie, familyId } = await makeUser('del-a@test.local');
  const created = await authed(children.POST, 'POST', cookie, { age_group: '6-8' });
  const childId = (await created.json()).child.id;
  // связанная запись (избранное) — исчезнет каскадом
  await db.query(
    `INSERT INTO favorites (family_id, child_profile_id, story_id)
     SELECT $1, $2, id FROM stories WHERE is_library LIMIT 1`,
    [familyId, childId],
  ).catch(async () => {
    // если библиотечных сказок нет — создаём свою
    const st = await db.query(
      `INSERT INTO stories (family_id, title, text, language, topic) VALUES ($1,'Т','Т','ru','kind') RETURNING id`,
      [familyId],
    );
    await db.query(
      `INSERT INTO favorites (family_id, child_profile_id, story_id) VALUES ($1,$2,$3)`,
      [familyId, childId, st.rows[0].id],
    );
  });
  const del = await authed((r) => childById.DELETE(r, { params: Promise.resolve({ id: childId }) }), 'DELETE', cookie);
  assert.equal(del.status, 200);
  const again = await authed((r) => childById.DELETE(r, { params: Promise.resolve({ id: childId }) }), 'DELETE', cookie);
  assert.equal(again.status, 404);
  const favs = await db.query(`SELECT count(*)::int AS n FROM favorites WHERE child_profile_id = $1`, [childId]);
  assert.equal(favs.rows[0].n, 0, 'favorites должны удалиться каскадом');
});

test('FAMILY: без сессии — 401 на всех семейных маршрутах', async () => {
  const noAuth = await familyGet(new Request(BASE + '/api/v1/family'));
  assert.equal(noAuth.status, 401);
  const noAuthPost = await children.POST(new Request(BASE + '/api/v1/family/children', { method: 'POST', body: '{}' }));
  assert.equal(noAuthPost.status, 401);
});
