// tests/integration/entitlements.test.ts — ИНТЕГРАЦИОННЫЕ тесты тарифов (PR-07).
// MASTER §7.3: план ТОЛЬКО из данных сервера; истечение подписки отключает Premium;
// чужая подписка не действует; лимиты проверяются ДО операции; usage_ledger пишется.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55437;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let entitlementsRoute: typeof import('../../app/api/v1/entitlements/route').GET;

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function makeUser(email: string): Promise<{ cookie: string; familyId: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.30' },
      body: JSON.stringify({ email, password: 'correct-horse-1' }),
    }),
  );
  assert.equal(res.status, 201);
  const cookie = cookiesOf(res);
  const { getFamiliesByParent } = await import('../../server/family/service');
  const { getAuthContext } = await import('../../server/auth/context');
  const ctx = await getAuthContext((await import('../../server/db/pool')).getDb()!, new Request(BASE, { headers: { cookie } }));
  const families = await getFamiliesByParent((await import('../../server/db/pool')).getDb()!, ctx!.parentId);
  return { cookie, familyId: families[0].id };
}

async function setSubscription(familyId: string, plan: string, status: string, periodEnd: Date | null, cancelAtEnd = false) {
  await db.query(
    `INSERT INTO subscriptions (family_id, provider, provider_subscription_id, plan, status, current_period_end, cancel_at_period_end)
     VALUES ($1, 'test', $2, $3, $4, $5, $6)`,
    [familyId, `sub-${Math.random().toString(36).slice(2)}`, plan, status, periodEnd, cancelAtEnd],
  );
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-ent-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_ent_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_ent_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_ent_test`;
  const m = await import('../../server/auth/mailer');
  m.setMailer(new m.TestMailer());
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  entitlementsRoute = (await import('../../app/api/v1/entitlements/route')).GET;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('ENT: без подписки — план free; лимиты Free применяются', async () => {
  const { cookie } = await makeUser('ent-free@test.local');
  const r = await entitlementsRoute(new Request(BASE + '/api/v1/entitlements', { headers: { cookie } }));
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.plan, 'free');
  assert.equal(b.premium, false);
  assert.equal(b.limits.stories_per_week, 10);
  assert.equal(b.limits.max_story_length, 'medium');
  assert.ok(b.reset_at);
});

test('ENT: активная подписка → premium; лимиты Premium (только по данным сервера)', async () => {
  const { cookie, familyId } = await makeUser('ent-prem@test.local');
  await setSubscription(familyId, 'premium_monthly', 'active', new Date(Date.now() + 30 * 24 * 3600 * 1000));
  const r = await entitlementsRoute(new Request(BASE + '/api/v1/entitlements', { headers: { cookie } }));
  const b = await r.json();
  assert.equal(b.plan, 'premium_monthly');
  assert.equal(b.premium, true);
  assert.equal(b.limits.stories_per_week, 60);
  assert.equal(b.limits.max_story_length, 'long');
  assert.equal(b.subscription.status, 'active');
});

test('ENT: истёкший период → Premium отключается (доступ к функциям закрывается)', async () => {
  const { cookie, familyId } = await makeUser('ent-exp@test.local');
  await setSubscription(familyId, 'premium_monthly', 'active', new Date(Date.now() - 24 * 3600 * 1000));
  const r = await entitlementsRoute(new Request(BASE + '/api/v1/entitlements', { headers: { cookie } }));
  const b = await r.json();
  assert.equal(b.plan, 'free', 'истёкшая подписка не должна давать Premium');
  assert.equal(b.premium, false);
});

test('ENT: отмена в конце периода сохраняет Premium до конца (cancel_at_period_end)', async () => {
  const { cookie, familyId } = await makeUser('ent-cancel@test.local');
  await setSubscription(familyId, 'premium_yearly', 'active', new Date(Date.now() + 10 * 24 * 3600 * 1000), true);
  const r = await entitlementsRoute(new Request(BASE + '/api/v1/entitlements', { headers: { cookie } }));
  const b = await r.json();
  assert.equal(b.plan, 'premium_yearly');
  assert.equal(b.subscription.cancel_at_period_end, true);
});

test('ENT (изоляция): чужая подписка не даёт Premium', async () => {
  const a = await makeUser('ent-iso-a@test.local');
  const b = await makeUser('ent-iso-b@test.local');
  await setSubscription(b.familyId, 'premium_monthly', 'active', new Date(Date.now() + 30 * 24 * 3600 * 1000));
  const ra = await entitlementsRoute(new Request(BASE + '/api/v1/entitlements', { headers: { cookie: a.cookie } }));
  const ba = await ra.json();
  assert.equal(ba.plan, 'free', 'подписка B не действует на A');
});

test('ENT: лимит генераций — проверка ДО операции; usage_ledger пишется', async () => {
  const { cookie, familyId } = await makeUser('ent-limit@test.local');
  const { checkStoryGeneration, recordUsage, getEntitlement } = await import('../../server/billing/entitlements');
  const pool = (await import('../../server/db/pool')).getDb()!;
  // заполним недельный лимит Free (10)
  for (let i = 0; i < 10; i++) {
    await recordUsage(pool, familyId, 'story_generate', 1, 'calls', 0.0007, `req-${i}`);
  }
  const check = await checkStoryGeneration(pool, familyId, 'medium');
  assert.equal(check.ok, false, 'лимит должен сработать ДО генерации');
  assert.equal(check.ok === false && check.code, 'limit');
  // длинная сказка в Free тоже запрещена
  await db.query(`DELETE FROM usage_ledger WHERE family_id = $1`, [familyId]);
  const longCheck = await checkStoryGeneration(pool, familyId, 'long');
  assert.equal(longCheck.ok, false, 'long недоступна в Free');
  const medCheck = await checkStoryGeneration(pool, familyId, 'medium');
  assert.equal(medCheck.ok, true);
  // usage_ledger накопился (повторная запись с одним request_id — отдельная строка,
  // идемпотентность внешних операций обеспечивается приложением по request_id)
  const e = await getEntitlement(pool, familyId);
  assert.equal(e.used.storiesThisWeek, 0, 'после очистки счётчик нулевой');
  await recordUsage(pool, familyId, 'story_generate', 1, 'calls', 0.0007, 'req-x');
  const e2 = await getEntitlement(pool, familyId);
  assert.equal(e2.used.storiesThisWeek, 1);
});

test('ENT: лимит детских профилей проверяется сервером', async () => {
  const { familyId } = await makeUser('ent-kids@test.local');
  const { checkChildProfile, recordUsage } = await import('../../server/billing/entitlements');
  const pool = (await import('../../server/db/pool')).getDb()!;
  void recordUsage;
  // добавим 2 профиля (лимит Free)
  for (let i = 0; i < 2; i++) {
    await db.query(`INSERT INTO child_profiles (family_id, age_group) VALUES ($1, '4-5')`, [familyId]);
  }
  const check = await checkChildProfile(pool, familyId);
  assert.equal(check.ok, false, 'лимит профилей Free (2) должен сработать');
});
