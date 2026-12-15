// tests/integration/admin.test.ts — ИНТЕГРАЦИОННЫЕ тесты аналитики и админки (ЭТАП 9).
// MASTER §9: события без персональных/детских данных; доступ к статистике — только
// администраторам; журнал аудита с фильтрами. Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55439;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let beaconRoute: typeof import('../../app/api/v1/analytics/events/route').POST;
let statsRoute: typeof import('../../app/api/v1/admin/stats/route').GET;
let auditRoute: typeof import('../../app/api/v1/admin/audit/route').GET;

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function makeUser(email: string): Promise<{ cookie: string; familyId: string; parentId: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.32' },
      body: JSON.stringify({ email, password: 'correct-horse-1' }),
    }),
  );
  assert.equal(res.status, 201);
  const cookie = cookiesOf(res);
  const { getAuthContext } = await import('../../server/auth/context');
  const { getFamiliesByParent } = await import('../../server/family/service');
  const pool = (await import('../../server/db/pool')).getDb()!;
  const ctx = await getAuthContext(pool, new Request(BASE, { headers: { cookie } }));
  const families = await getFamiliesByParent(pool, ctx!.parentId);
  return { cookie, familyId: families[0].id, parentId: ctx!.parentId };
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-adm-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_adm_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_adm_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_adm_test`;
  process.env.ADMIN_EMAILS = 'admin@test.local, Second@Test.local';
  const m = await import('../../server/auth/mailer');
  m.setMailer(new m.TestMailer());
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  beaconRoute = (await import('../../app/api/v1/analytics/events/route')).POST;
  statsRoute = (await import('../../app/api/v1/admin/stats/route')).GET;
  auditRoute = (await import('../../app/api/v1/admin/audit/route')).GET;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

let adminCache: { cookie: string; familyId: string; parentId: string } | null = null;
/** Единый администратор: 'Admin@test.local' — заодно проверка без учёта регистра. */
async function adminUser() {
  if (!adminCache) adminCache = await makeUser('Admin@test.local');
  return adminCache;
}

function postBeacon(events: unknown): Promise<Response> {
  return beaconRoute(
    new Request(BASE + '/api/v1/analytics/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events }),
    }),
  );
}

test('BEACON: корректные события сохраняются; некорректные → 400; пакет >20 → 400', async () => {
  const r = await postBeacon([
    { event: 'story_saved_cloud', lang: 'ru', topic: 'sleep' },
    { event: 'audio_played', lang: 'uk' },
    { event: 'checkout_started' },
  ]);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).saved, 3);
  const rows = await db.query(`SELECT event, lang, topic FROM analytics_events ORDER BY id`);
  assert.equal(rows.rows.length, 3);
  assert.equal(rows.rows[0].topic, 'sleep');
  assert.equal((await postBeacon([{ event: 'evil_event' }])).status, 400);
  assert.equal((await postBeacon([{ event: 'audio_played', lang: 'de' }])).status, 400);
  assert.equal((await postBeacon([{ event: 'audio_played', topic: 'hacked' }])).status, 400);
  assert.equal((await postBeacon([])).status, 400);
  const big = await postBeacon(Array.from({ length: 21 }, () => ({ event: 'premium_cta' })));
  assert.equal(big.status, 400);
});

test('BEACON (приватность): в analytics_events нет идентификаторов — только id/event/lang/topic/created_at', async () => {
  const cols = await db.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'analytics_events' ORDER BY column_name`,
  );
  const names = cols.rows.map((r) => String(r.column_name));
  assert.deepEqual(names, ['created_at', 'event', 'id', 'lang', 'topic'],
    'события аналитики не должны хранить идентификаторы или текст');
});

test('ADMIN: без сессии → 401; не админ → 403; админ (ADMIN_EMAILS, без учёта регистра) → 200', async () => {
  const anon = await statsRoute(new Request(BASE + '/api/v1/admin/stats'));
  assert.equal(anon.status, 401);
  const user = await makeUser('adm-user@test.local');
  const denied = await statsRoute(new Request(BASE + '/api/v1/admin/stats', { headers: { cookie: user.cookie } }));
  assert.equal(denied.status, 403);
  const admin = await adminUser(); // регистр не важен
  const okRes = await statsRoute(new Request(BASE + '/api/v1/admin/stats', { headers: { cookie: admin.cookie } }));
  assert.equal(okRes.status, 200);
  const b = await okRes.json();
  assert.ok(b.stats.families.total >= 2);
  assert.ok(b.stats.accounts.total >= 2);
  assert.equal(typeof b.stats.errors.failed_logins_24h, 'number');
  // ЭТАП 12: наблюдаемость — хранилище и очередь задач (без персональных данных)
  assert.ok(b.stats.storage.db_bytes > 0, 'размер БД в статистике');
  assert.ok(Array.isArray(b.stats.storage.top_tables) && b.stats.storage.top_tables.length > 0, 'топ-таблицы в статистике');
  assert.equal(typeof b.stats.jobs.queued, 'number');
  assert.equal(typeof b.stats.jobs.failed, 'number');
  assert.equal(typeof b.stats.jobs.oldest_queued_seconds, 'number');
  assert.ok(!JSON.stringify(b.stats).includes('admin@test.local'), 'email не должен попадать в статистику');
});

test('ADMIN STATS: агрегаты отражают сиды (сказки, аудио, активность, аналитика)', async () => {
  const admin = await adminUser();
  // сид: сказка + аудио + позиция другой семьи
  await db.query(
    `INSERT INTO stories (family_id, client_id, title, text, language, topic) VALUES ($1, 'c1', 'Т', 'Текст', 'uk', 'sleep')`,
    [admin.familyId],
  );
  await db.query(
    `INSERT INTO audio_assets (story_id, storage_key, voice, language, speed, format, file_size, checksum, params_hash)
     SELECT id, 'k', 'nova', 'uk', 0.85, 'mp3', 1000, repeat('a', 64), 'ph' FROM stories WHERE family_id = $1 LIMIT 1`,
    [admin.familyId],
  );
  const r = await statsRoute(new Request(BASE + '/api/v1/admin/stats', { headers: { cookie: admin.cookie } }));
  const s = (await r.json()).stats;
  assert.ok(s.stories.total >= 1);
  assert.ok(s.stories.by_language.uk >= 1, 'сказка по языку учтена');
  assert.ok(s.audio.assets >= 1);
  assert.ok(s.audio.total_bytes >= 1000);
  assert.ok(s.families.active_30d >= 1, 'активная семья учтена');
  assert.ok(s.analytics.story_saved_cloud >= 1, 'события аналитики учтены');
});

test('ADMIN AUDIT: журнал с фильтрами и пагинацией; без персональных данных', async () => {
  const admin = await adminUser();
  await db.query(
    `INSERT INTO audit_logs (family_id, action, resource_type, resource_id) VALUES
     ($1, 'billing.subscription.activated', 'subscription', 'sub-1'),
     ($1, 'billing.payment.refunded', 'subscription', 'sub-2'),
     ($1, 'account.deleted', 'parent_account', 'acc-1')`,
    [admin.familyId],
  );
  const call = (q: string) => auditRoute(new Request(BASE + `/api/v1/admin/audit${q}`, { headers: { cookie: admin.cookie } }));
  const all = await (await call('')).json();
  assert.ok(all.total >= 3);
  const filtered = await (await call('?action=billing.')).json();
  assert.equal(filtered.total, 2, 'фильтр по префиксу действия');
  for (const row of filtered.audit) assert.ok(row.action.startsWith('billing.'));
  const paged = await (await call('?limit=1&offset=0')).json();
  assert.equal(paged.audit.length, 1);
  assert.equal(paged.limit, 1);
  const bad = await call('?from=not-a-date');
  assert.equal(bad.status, 400);
  const raw = JSON.stringify(all.audit);
  assert.ok(!raw.includes('@'), 'email не должен попадать в журнал аудита');
});
