// tests/integration/privacy.test.ts — ИНТЕГРАЦИОННЫЕ тесты приватности (ЭТАП 11).
// MASTER §11: согласия родителя, экспорт, удаление с квотой отмены, обезличивание
// платёжных записей, сроки хранения. Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55440;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let loginRoute: typeof import('../../app/api/v1/auth/login/route').POST;
let accountDelete: typeof import('../../app/api/v1/auth/account/route').DELETE;
let restoreRoute: typeof import('../../app/api/v1/auth/account/restore/route').POST;
let consentsRoute: typeof import('../../app/api/v1/consents/route');
let revokeRoute: typeof import('../../app/api/v1/consents/[type]/revoke/route').POST;
let exportRoute: typeof import('../../app/api/v1/family/export/route').GET;
let cleanupRoute: typeof import('../../app/api/v1/admin/retention/cleanup/route').POST;
let statsRoute: typeof import('../../app/api/v1/admin/stats/route').GET;
let mailer: import('../../server/auth/mailer').TestMailer;

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

function csrfOf(cookie: string): string {
  const m = /(?:^|;\s*)lullaby_csrf=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1]) : '';
}

async function makeUser(email: string): Promise<{ cookie: string; familyId: string; parentId: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.33' },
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
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-priv-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_priv_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_priv_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_priv_test`;
  process.env.ADMIN_EMAILS = 'priv-admin@test.local';
  mailer = new (await import('../../server/auth/mailer')).TestMailer();
  (await import('../../server/auth/mailer')).setMailer(mailer);
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  loginRoute = (await import('../../app/api/v1/auth/login/route')).POST;
  accountDelete = (await import('../../app/api/v1/auth/account/route')).DELETE;
  restoreRoute = (await import('../../app/api/v1/auth/account/restore/route')).POST;
  consentsRoute = await import('../../app/api/v1/consents/route');
  revokeRoute = (await import('../../app/api/v1/consents/[type]/revoke/route')).POST;
  exportRoute = (await import('../../app/api/v1/family/export/route')).GET;
  cleanupRoute = (await import('../../app/api/v1/admin/retention/cleanup/route')).POST;
  statsRoute = (await import('../../app/api/v1/admin/stats/route')).GET;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('CONSENTS: выдача → активно; отзыв → отозвано; неизвестный тип → 400; изоляция семей', async () => {
  const a = await makeUser('priv-cons-a@test.local');
  const b = await makeUser('priv-cons-b@test.local');
  const grant = await consentsRoute.POST(
    new Request(BASE + '/api/v1/consents', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ consent_type: 'analytics', granted: true }),
    }),
  );
  assert.equal(grant.status, 201);
  const bad = await consentsRoute.POST(
    new Request(BASE + '/api/v1/consents', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ consent_type: 'evil', granted: true }),
    }),
  );
  assert.equal(bad.status, 400);
  const notGranted = await consentsRoute.POST(
    new Request(BASE + '/api/v1/consents', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ consent_type: 'marketing' }),
    }),
  );
  assert.equal(notGranted.status, 400, 'без granted:true согласие не выдаётся');
  let list = await (await consentsRoute.GET(new Request(BASE + '/api/v1/consents', { headers: { cookie: a.cookie } }))).json();
  const active = list.consents.filter((c: { revoked_at: string | null }) => !c.revoked_at);
  assert.equal(active.length, 1);
  assert.equal(active[0].consent_type, 'analytics');
  assert.ok(list.policy_version, 'версия политики фиксируется');
  const rev = await revokeRoute(
    new Request(BASE + '/api/v1/consents/analytics/revoke', {
      method: 'POST',
      headers: { cookie: a.cookie },
    }),
    { params: Promise.resolve({ type: 'analytics' }) },
  );
  assert.equal(rev.status, 200);
  list = await (await consentsRoute.GET(new Request(BASE + '/api/v1/consents', { headers: { cookie: a.cookie } }))).json();
  assert.equal(list.consents.filter((c: { revoked_at: string | null }) => !c.revoked_at).length, 0);
  // изоляция: у семьи B пусто
  const listB = await (await consentsRoute.GET(new Request(BASE + '/api/v1/consents', { headers: { cookie: b.cookie } }))).json();
  assert.equal(listB.consents.length, 0, 'согласия чужой семьи не видны');
});

test('EXPORT: полный пакет данных семьи; БЕЗ секретов; только свои данные', async () => {
  const a = await makeUser('priv-exp-a@test.local');
  await db.query(
    `INSERT INTO child_profiles (family_id, display_name, age_group) VALUES ($1, 'Соня', '4-5')`,
    [a.familyId],
  );
  await db.query(
    `INSERT INTO stories (family_id, client_id, title, text, language, topic) VALUES ($1, 'c1', 'Сказка', 'Текст', 'uk', 'sleep')`,
    [a.familyId],
  );
  await consentsRoute.POST(
    new Request(BASE + '/api/v1/consents', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ consent_type: 'data_processing', granted: true }),
    }),
  );
  const r = await exportRoute(new Request(BASE + '/api/v1/family/export', { headers: { cookie: a.cookie } }));
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.parent.email, 'priv-exp-a@test.local');
  assert.equal(b.child_profiles.length, 1);
  assert.equal(b.stories[0].text, 'Текст');
  assert.equal(b.stories[0].language, 'uk');
  assert.equal(b.consents.length, 1);
  const raw = JSON.stringify(b);
  assert.ok(!raw.includes('password'), 'экспорт не должен содержать секретов');
  assert.ok(!raw.includes('token_hash'));
  assert.ok(!raw.includes('session'));
  // изоляция: чужой аккаунт не видит эти данные
  const other = await makeUser('priv-exp-b@test.local');
  const b2 = await (await exportRoute(new Request(BASE + '/api/v1/family/export', { headers: { cookie: other.cookie } }))).json();
  assert.equal(b2.stories.length, 0);
  assert.equal(b2.child_profiles.length, 0);
});

test('DELETION+RESTORE: удаление блокирует вход; ссылка из письма отменяет удаление', async () => {
  const u = await makeUser('priv-del@test.local');
  const del = await accountDelete(
    new Request(BASE + '/api/v1/auth/account', {
      method: 'DELETE',
      headers: { cookie: u.cookie, 'x-csrf-token': csrfOf(u.cookie) },
    }),
  );
  assert.equal(del.status, 200);
  // письмо со ссылкой отмены
  const mail = mailer.lastTo('priv-del@test.local');
  assert.ok(mail && mail.body.includes('/account/restore?token='), 'письмо со ссылкой отмены отправлено');
  const token = /restore\?token=([A-Za-z0-9_-]+)/.exec(mail!.body)![1];
  // вход блокируется
  const login = await loginRoute(
    new Request(BASE + '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.34' },
      body: JSON.stringify({ email: 'priv-del@test.local', password: 'correct-horse-1' }),
    }),
  );
  assert.equal(login.status, 401, 'после запроса удаления вход закрыт');
  // отмена удаления по токену
  const restore = await restoreRoute(
    new Request(BASE + '/api/v1/auth/account/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  );
  assert.equal(restore.status, 200);
  const login2 = await loginRoute(
    new Request(BASE + '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.34' },
      body: JSON.stringify({ email: 'priv-del@test.local', password: 'correct-horse-1' }),
    }),
  );
  assert.equal(login2.status, 200, 'после отмены вход работает');
  // повторное использование токена → 400
  const again = await restoreRoute(
    new Request(BASE + '/api/v1/auth/account/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  );
  assert.equal(again.status, 400);
});

test('PURGE: hard-delete по истечении квоты; платёжные записи обезличены; аудит сохранён', async () => {
  const u = await makeUser('priv-purge@test.local');
  // сид: сказка, профиль, платежи
  await db.query(`INSERT INTO child_profiles (family_id, age_group) VALUES ($1, '4-5')`, [u.familyId]);
  await db.query(
    `INSERT INTO stories (family_id, client_id, title, text, language, topic) VALUES ($1, 'p1', 'Т', 'Текст', 'ru', 'kind')`,
    [u.familyId],
  );
  await db.query(
    `INSERT INTO usage_ledger (family_id, operation, quantity, unit, provider_cost) VALUES ($1, 'story_generate', 1, 'calls', 0.001)`,
    [u.familyId],
  );
  await db.query(
    `INSERT INTO subscriptions (family_id, provider, provider_subscription_id, plan, status) VALUES ($1, 'sandbox', 'sb_sub_purge', 'premium_monthly', 'canceled')`,
    [u.familyId],
  );
  // запрос удаления 31 день назад → квота истекла
  await db.query(`UPDATE parent_accounts SET deletion_requested_at = now() - interval '31 days' WHERE id = $1`, [u.parentId]);
  const { purgeDueAccounts } = await import('../../server/family/deletion');
  const pool = (await import('../../server/db/pool')).getDb()!;
  const purged = await purgeDueAccounts(pool);
  assert.ok(purged >= 1, 'просроченный аккаунт должен быть удалён');
  // данные семьи удалены
  for (const [q, label] of [
    [`SELECT count(*)::int AS n FROM parent_accounts WHERE id = $1`, 'parent'],
    [`SELECT count(*)::int AS n FROM child_profiles WHERE family_id = $1`, 'child_profiles'],
    [`SELECT count(*)::int AS n FROM stories WHERE family_id = $1`, 'stories'],
    [`SELECT count(*)::int AS n FROM auth_sessions WHERE parent_id = $1`, 'sessions'],
    [`SELECT count(*)::int AS n FROM auth_tokens WHERE parent_id = $1`, 'tokens'],
    [`SELECT count(*)::int AS n FROM families WHERE id = $1`, 'family'],
  ] as Array<[string, string]>) {
    const r = await db.query(q, [label === 'parent' || label === 'sessions' || label === 'tokens' ? u.parentId : u.familyId]);
    assert.equal(r.rows[0].n, 0, `${label} должен быть удалён`);
  }
  // платёжные записи сохранены обезличенно
  const ledger = await db.query(`SELECT count(*)::int AS n FROM usage_ledger WHERE family_id IS NULL`);
  assert.ok(ledger.rows[0].n >= 1, 'usage_ledger сохраняется (обезличенно)');
  const sub = await db.query(`SELECT count(*)::int AS n FROM subscriptions WHERE provider_subscription_id = 'sb_sub_purge' AND family_id IS NULL`);
  assert.equal(sub.rows[0].n, 1, 'подписка сохраняется (обезличенно)');
  // аудит сохраняется
  const audit = await db.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'account.deleted' AND family_id IS NULL`);
  assert.ok(audit.rows[0].n >= 1, 'audit_logs переживает удаление (family_id обнулён)');
});

test('RETENTION: старая аналитика удаляется, свежая остаётся; admin-cleanup доступен только админу', async () => {
  await db.query(`INSERT INTO analytics_events (event, lang, created_at) VALUES ('audio_played', 'ru', now() - interval '14 months')`);
  await db.query(`INSERT INTO analytics_events (event, lang, created_at) VALUES ('audio_played', 'uk', now() - interval '1 month')`);
  const { cleanupAnalytics, analyticsCutoff } = await import('../../server/analytics/retention');
  const pool = (await import('../../server/db/pool')).getDb()!;
  assert.ok(analyticsCutoff(new Date('2026-12-12T00:00:00Z')).getTime() < new Date('2026-01-01').getTime());
  const removed = await cleanupAnalytics(pool);
  assert.ok(removed >= 1, 'старые события удалены');
  const left = await db.query(`SELECT count(*)::int AS n FROM analytics_events WHERE created_at < now() - interval '13 months'`);
  assert.equal(left.rows[0].n, 0);
  const recent = await db.query(`SELECT count(*)::int AS n FROM analytics_events`);
  assert.ok(recent.rows[0].n >= 1, 'свежие события сохранены');
  // admin-cleanup: 403 для не-админа, 200 для админа
  const anon = await cleanupRoute(new Request(BASE + '/api/v1/admin/retention/cleanup', { method: 'POST' }));
  assert.equal(anon.status, 401);
  const user = await makeUser('priv-notadmin@test.local');
  const denied = await cleanupRoute(new Request(BASE + '/api/v1/admin/retention/cleanup', { method: 'POST', headers: { cookie: user.cookie } }));
  assert.equal(denied.status, 403);
  const admin = await makeUser('priv-admin@test.local');
  const okRes = await cleanupRoute(new Request(BASE + '/api/v1/admin/retention/cleanup', { method: 'POST', headers: { cookie: admin.cookie } }));
  assert.equal(okRes.status, 200);
  const body = await okRes.json();
  assert.equal(typeof body.purged_accounts, 'number');
  assert.equal(typeof body.purged_analytics_events, 'number');
  // и статистика админа работает
  const stats = await statsRoute(new Request(BASE + '/api/v1/admin/stats', { headers: { cookie: admin.cookie } }));
  assert.equal(stats.status, 200);
});
