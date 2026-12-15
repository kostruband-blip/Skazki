// ЭТАП 8: платёжный адаптер — подпись webhook и нормализация событий.
// Требования: подпись обязательна и сверяется timing-safe; подделка/чужой секрет/
// просроченная метка времени отклоняются; normalize принимает только каталог событий.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  SandboxPaymentAdapter,
  signSandboxBody,
  sandboxCustomerFor,
  familyFromSandboxCustomer,
  webhookSecret,
  BILLING_EVENT_TYPES,
  type NormalizedBillingEvent,
} from '../server/billing/payment-adapter';

const SECRET = 'test-webhook-secret-0123456789';
let savedSecret: string | undefined;

beforeEach(() => {
  savedSecret = process.env.PAYMENTS_WEBHOOK_SECRET;
  process.env.PAYMENTS_WEBHOOK_SECRET = SECRET;
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.PAYMENTS_WEBHOOK_SECRET;
  else process.env.PAYMENTS_WEBHOOK_SECRET = savedSecret;
});

const validPayload = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    provider_event_id: 'evt_1',
    type: 'subscription.activated',
    data: {
      customer_id: 'sb_cus_11111111-2222-3333-4444-555555555555',
      subscription_id: 'sb_sub_1',
      plan: 'premium_monthly',
      status: 'active',
      period: { start: '2026-12-12T00:00:00.000Z', end: '2027-01-12T00:00:00.000Z' },
      cancel_at_period_end: false,
    },
    ...over,
  });

test('подпись: корректная принимается; подделка тела/подписи/чужой секрет — отклоняется', () => {
  const a = new SandboxPaymentAdapter();
  const raw = validPayload();
  const sig = signSandboxBody(raw, SECRET);
  assert.equal(a.verifySignature(raw, sig), true);
  assert.equal(a.verifySignature(raw + ' ', sig), false);
  assert.equal(a.verifySignature(raw, 't=1,v1=' + 'a'.repeat(64)), false);
  assert.equal(a.verifySignature(raw, signSandboxBody(raw, 'other-secret-0123456789abcdef')), false);
  assert.equal(a.verifySignature(raw, null), false);
  assert.equal(a.verifySignature(raw, 'garbage'), false);
});

test('подпись: просроченная метка времени (>5 мин) отклоняется; без секрета — fail closed', () => {
  const a = new SandboxPaymentAdapter();
  const raw = validPayload();
  const old = Math.floor(Date.now() / 1000) - 600;
  assert.equal(a.verifySignature(raw, signSandboxBody(raw, SECRET, old)), false);
  delete process.env.PAYMENTS_WEBHOOK_SECRET;
  assert.equal(webhookSecret(), null);
  assert.equal(a.verifySignature(raw, signSandboxBody(raw, SECRET)), false);
});

test('webhookSecret: слишком короткий секрет не принимается', () => {
  process.env.PAYMENTS_WEBHOOK_SECRET = 'short';
  assert.equal(webhookSecret(), null);
});

test('normalize: корректное событие → NormalizedBillingEvent со всеми полями', () => {
  const a = new SandboxPaymentAdapter();
  const e = a.normalize(validPayload()) as NormalizedBillingEvent;
  assert.ok(e);
  assert.equal(e.providerEventId, 'evt_1');
  assert.equal(e.type, 'subscription.activated');
  assert.equal(e.data.customerId, 'sb_cus_11111111-2222-3333-4444-555555555555');
  assert.equal(e.data.subscriptionId, 'sb_sub_1');
  assert.equal(e.data.plan, 'premium_monthly');
  assert.equal(e.data.status, 'active');
  assert.equal(e.data.period.end, '2027-01-12T00:00:00.000Z');
  assert.equal(e.data.cancelAtPeriodEnd, false);
});

test('normalize: только каталог типов событий; битый JSON/пустые id → null', () => {
  const a = new SandboxPaymentAdapter();
  for (const t of BILLING_EVENT_TYPES) {
    const e = a.normalize(validPayload({ type: t }));
    assert.ok(e, `тип ${t} должен приниматься`);
    assert.equal(e.type, t);
  }
  assert.equal(a.normalize(validPayload({ type: 'evil.event' })), null);
  assert.equal(a.normalize('not-json'), null);
  assert.equal(a.normalize(JSON.stringify({ provider_event_id: '', type: 'subscription.activated', data: {} })), null);
  assert.equal(
    a.normalize(JSON.stringify({ provider_event_id: 'e', type: 'subscription.activated', data: { customer_id: '', subscription_id: 's' } })),
    null,
  );
  assert.equal(a.normalize(JSON.stringify({ provider_event_id: 'e', type: 'subscription.activated', data: { customer_id: 'c' } })), null);
});

test('sandbox customer_id: кодирование/декодирование семьи; мусор → null', () => {
  const fam = '11111111-2222-3333-4444-555555555555';
  assert.equal(familyFromSandboxCustomer(sandboxCustomerFor(fam)), fam);
  assert.equal(familyFromSandboxCustomer('sb_cus_not-a-uuid'), null);
  assert.equal(familyFromSandboxCustomer('cus_stripe_like'), null);
});

test('createCheckout/createPortal: sandbox-адреса, флаг sandbox', () => {
  const a = new SandboxPaymentAdapter();
  const c = a.createCheckout({ familyId: 'f1', plan: 'premium_monthly', successUrl: '/s', cancelUrl: '/c' });
  assert.equal(c.sandbox, true);
  assert.ok(c.checkoutUrl.includes('checkout=sandbox'));
  assert.ok(c.checkoutUrl.includes('plan=premium_monthly'));
  const p = a.createPortal({ familyId: 'f1' });
  assert.equal(p.sandbox, true);
  assert.ok(p.portalUrl.includes('portal=sandbox'));
});
