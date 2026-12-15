// tests/integration/payments.test.ts — ИНТЕГРАЦИОННЫЕ тесты платежей (ЭТАП 8).
// MASTER §8.4: успех/отказ/повтор/задержка/отмена/возврат/истечение; подпись webhook
// обязательна; идемпотентность по provider_event_id; план — только из данных сервера.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55438;
const SECRET = 'payments-int-secret-0123456789';
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

let register: typeof import('../../app/api/v1/auth/register/route').POST;
let webhookRoute: typeof import('../../app/api/v1/payments/webhook/route').POST;
let checkoutRoute: typeof import('../../app/api/v1/billing/checkout/route').POST;
let portalRoute: typeof import('../../app/api/v1/billing/portal/route').POST;
let subscriptionRoute: typeof import('../../app/api/v1/billing/subscription/route').GET;
let sandboxCompleteRoute: typeof import('../../app/api/v1/billing/sandbox/complete/route').POST;
let signSandboxBody: typeof import('../../server/billing/payment-adapter').signSandboxBody;
let sandboxCustomerFor: typeof import('../../server/billing/payment-adapter').sandboxCustomerFor;

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function makeUser(email: string): Promise<{ cookie: string; familyId: string }> {
  const res = await register(
    new Request(BASE + '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.31' },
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
  return { cookie, familyId: families[0].id };
}

function eventPayload(
  type: string,
  familyId: string,
  subscriptionId: string,
  data: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    provider_event_id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    data: {
      customer_id: sandboxCustomerFor(familyId),
      subscription_id: subscriptionId,
      plan: 'premium_monthly',
      status: 'active',
      period: {
        start: new Date(Date.now() - 3600_000).toISOString(),
        end: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
      },
      cancel_at_period_end: false,
      ...data,
    },
  });
}

async function postWebhook(raw: string, signature?: string | null): Promise<Response> {
  return webhookRoute(
    new Request(BASE + '/api/v1/payments/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(signature ? { 'x-payment-signature': signature } : {}) },
      body: raw,
    }),
  );
}

function signedWebhook(raw: string): Promise<Response> {
  return postWebhook(raw, signSandboxBody(raw, SECRET));
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-pay-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_pay_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_pay_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_pay_test`;
  process.env.PAYMENTS_WEBHOOK_SECRET = SECRET;
  process.env.PAYMENTS_PROVIDER = 'sandbox';
  const m = await import('../../server/auth/mailer');
  m.setMailer(new m.TestMailer());
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  webhookRoute = (await import('../../app/api/v1/payments/webhook/route')).POST;
  checkoutRoute = (await import('../../app/api/v1/billing/checkout/route')).POST;
  portalRoute = (await import('../../app/api/v1/billing/portal/route')).POST;
  subscriptionRoute = (await import('../../app/api/v1/billing/subscription/route')).GET;
  sandboxCompleteRoute = (await import('../../app/api/v1/billing/sandbox/complete/route')).POST;
  const adapter = await import('../../server/billing/payment-adapter');
  signSandboxBody = adapter.signSandboxBody;
  sandboxCustomerFor = adapter.sandboxCustomerFor;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('WEBHOOK: без подписи/с неверной подписью → 401; битый payload → 400', async () => {
  const { familyId } = await makeUser('pay-sig@test.local');
  const raw = eventPayload('subscription.activated', familyId, 'sb_sub_sig1');
  assert.equal((await postWebhook(raw)).status, 401, 'без подписи должно быть 401');
  assert.equal((await postWebhook(raw, `t=${Math.floor(Date.now() / 1000)},v1=${'a'.repeat(64)}`)).status, 401);
  assert.equal((await postWebhook('not-json', signSandboxBody('not-json', SECRET))).status, 400);
  const bad = JSON.stringify({ provider_event_id: 'e', type: 'unknown.type', data: {} });
  assert.equal((await postWebhook(bad, signSandboxBody(bad, SECRET))).status, 400);
});

test('УСПЕХ: subscription.activated → 200, Premium по данным сервера, событие сохранено, audit есть', async () => {
  const { cookie, familyId } = await makeUser('pay-ok@test.local');
  const raw = eventPayload('subscription.activated', familyId, 'sb_sub_ok1', { plan: 'premium_monthly' });
  const r = await signedWebhook(raw);
  assert.equal(r.status, 200);
  const sub = await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }));
  const b = await sub.json();
  assert.equal(b.plan, 'premium_monthly');
  assert.equal(b.premium, true);
  assert.equal(b.subscription.status, 'active');
  assert.equal(b.subscription.cancel_at_period_end, false);
  assert.ok(b.subscription.current_period_end, 'snake_case поле периода');
  const ev = await db.query(
    `SELECT status FROM webhook_events WHERE provider = 'sandbox' AND payload->>'provider_event_id' = $1`,
    [JSON.parse(raw).provider_event_id],
  );
  assert.equal(ev.rows[0].status, 'processed', 'событие сохранено и обработано');
  const audit = await db.query(`SELECT count(*)::int AS n FROM audit_logs WHERE family_id = $1 AND action = 'billing.subscription.activated'`, [familyId]);
  assert.equal(audit.rows[0].n, 1, 'audit_log должен быть записан');
});

test('ПОВТОР: повторная доставка того же события идемпотентна (200, без дублей)', async () => {
  const { familyId } = await makeUser('pay-dup@test.local');
  const raw = eventPayload('subscription.activated', familyId, 'sb_sub_dup1');
  const sig = signSandboxBody(raw, SECRET);
  assert.equal((await postWebhook(raw, sig)).status, 200);
  const again = await postWebhook(raw, sig);
  assert.equal(again.status, 200);
  const b = await again.json();
  assert.equal(b.duplicate, true, 'вторая доставка должна быть отмечена как повтор');
  const rows = await db.query(`SELECT count(*)::int AS n FROM subscriptions WHERE provider_subscription_id = 'sb_sub_dup1'`);
  assert.equal(rows.rows[0].n, 1, 'подписка не должна дублироваться');
  const ev = await db.query(`SELECT status FROM webhook_events WHERE provider = 'sandbox' AND payload->>'provider_event_id' = $1`, [JSON.parse(raw).provider_event_id]);
  assert.equal(ev.rows[0].status, 'processed');
});

test('ОТКАЗ: invoice.payment_failed → past_due → план free (Premium не действует)', async () => {
  const { cookie, familyId } = await makeUser('pay-fail@test.local');
  await signedWebhook(eventPayload('subscription.activated', familyId, 'sb_sub_fail1'));
  await signedWebhook(eventPayload('invoice.payment_failed', familyId, 'sb_sub_fail1', { status: 'past_due' }));
  const b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'free', 'past_due не даёт Premium');
  assert.equal(b.subscription.status, 'past_due');
});

test('ОТМЕНА + ИСТЕЧЕНИЕ: cancel_scheduled сохраняет Premium до конца периода, после — free', async () => {
  const { cookie, familyId } = await makeUser('pay-cancel@test.local');
  await signedWebhook(eventPayload('subscription.activated', familyId, 'sb_sub_c1'));
  await signedWebhook(eventPayload('subscription.cancel_scheduled', familyId, 'sb_sub_c1', { cancel_at_period_end: true }));
  let b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'premium_monthly', 'до конца периода Premium сохраняется');
  assert.equal(b.subscription.cancel_at_period_end, true);
  // период истёк (задержка обновления провайдера — resolvePlan честно выключает)
  await db.query(`UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE provider_subscription_id = 'sb_sub_c1'`);
  b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'free', 'после конца периода — free');
});

test('ВОЗВРАТ: payment.refunded → Premium снимается сразу', async () => {
  const { cookie, familyId } = await makeUser('pay-ref@test.local');
  await signedWebhook(eventPayload('subscription.activated', familyId, 'sb_sub_r1'));
  await signedWebhook(eventPayload('payment.refunded', familyId, 'sb_sub_r1', { status: 'canceled' }));
  const b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'free', 'возврат снимает Premium');
});

test('ЗАДЕРЖКА: событие с уже истёкшим периодом не даёт Premium', async () => {
  const { cookie, familyId } = await makeUser('pay-late@test.local');
  await signedWebhook(
    eventPayload('subscription.activated', familyId, 'sb_sub_late1', {
      period: { start: new Date(Date.now() - 60 * 24 * 3600_000).toISOString(), end: new Date(Date.now() - 30 * 24 * 3600_000).toISOString() },
    }),
  );
  const b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'free', 'задержанное событие со старым периодом не продлевает доступ');
});

test('ИЗОЛЯЦИЯ: событие семьи B не меняет план семьи A; неизвестный customer → 400 и событие failed', async () => {
  const a = await makeUser('pay-iso-a@test.local');
  const b = await makeUser('pay-iso-b@test.local');
  await signedWebhook(eventPayload('subscription.activated', b.familyId, 'sb_sub_iso1'));
  const ra = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie: a.cookie } }))).json();
  assert.equal(ra.plan, 'free', 'чужая подписка не действует');
  const unknown = eventPayload('subscription.activated', '00000000-0000-0000-0000-000000000000', 'sb_sub_x');
  assert.equal((await signedWebhook(unknown)).status, 400);
  const ev = await db.query(`SELECT status FROM webhook_events WHERE provider = 'sandbox' AND payload->>'provider_event_id' = $1`, [JSON.parse(unknown).provider_event_id]);
  assert.equal(ev.rows[0].status, 'failed');
});

test('CHECKOUT/PORTAL: sandbox-оплата создаётся на сервере; невалидный план → 400; без сессии → 401', async () => {
  const { cookie } = await makeUser('pay-co@test.local');
  const r = await checkoutRoute(
    new Request(BASE + '/api/v1/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ plan: 'premium_yearly' }),
    }),
  );
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.equal(b.sandbox, true);
  assert.ok(String(b.checkout_url).includes('premium_yearly'));
  const bad = await checkoutRoute(
    new Request(BASE + '/api/v1/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ plan: 'enterprise' }),
    }),
  );
  assert.equal(bad.status, 400);
  const anon = await checkoutRoute(
    new Request(BASE + '/api/v1/billing/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'premium_monthly' }),
    }),
  );
  assert.equal(anon.status, 401);
  const p = await portalRoute(new Request(BASE + '/api/v1/billing/portal', { method: 'POST', headers: { cookie } }));
  assert.equal(p.status, 200);
  assert.ok(String((await p.json()).portal_url).includes('portal=sandbox'));
});

test('SANDBOX-ЦИКЛ: success → Premium → cancel (до конца) → refund → free; события сохраняются', async () => {
  const { cookie, familyId } = await makeUser('pay-full@test.local');
  const call = (outcome: string, plan?: string) =>
    sandboxCompleteRoute(
      new Request(BASE + '/api/v1/billing/sandbox/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ outcome, ...(plan ? { plan } : {}) }),
      }),
    );
  const ok = await call('success', 'premium_yearly');
  assert.equal(ok.status, 200);
  let b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'premium_yearly');
  assert.equal(b.subscription.status, 'active');
  const cancel = await call('cancel');
  assert.equal(cancel.status, 200);
  b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'premium_yearly', 'после отмены Premium до конца периода');
  assert.equal(b.subscription.cancel_at_period_end, true);
  const refund = await call('refund');
  assert.equal(refund.status, 200);
  b = await (await subscriptionRoute(new Request(BASE + '/api/v1/billing/subscription', { headers: { cookie } }))).json();
  assert.equal(b.plan, 'free', 'возврат снимает Premium сразу');
  const events = await db.query(
    `SELECT count(*)::int AS n FROM webhook_events WHERE provider = 'sandbox' AND payload->'data'->>'customer_id' = $1`,
    [sandboxCustomerFor(familyId)],
  );
  assert.ok(events.rows[0].n >= 3, 'все события симулятора сохранены');
});
