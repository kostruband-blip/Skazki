// POST /api/v1/billing/sandbox/complete — СИМУЛЯТОР платёжного провайдера.
// Доступен ТОЛЬКО при PAYMENTS_PROVIDER=sandbox (продакшен-провайдер не подключён).
// Полный цикл «провайдера»: событие подписывается секретом → проверяется подпись →
// нормализация → идемпотентное сохранение → применение (тот же путь, что у webhook).
// Секрет подписи остаётся на сервере; браузер его не видит.
import { randomUUID } from 'node:crypto';
import { getAuthContext } from '../../../../../../server/auth/context';
import { ensureFamily } from '../../../../../../server/family/service';
import {
  getPaymentAdapter,
  sandboxCustomerFor,
  type SandboxPaymentAdapter,
} from '../../../../../../server/billing/payment-adapter';
import { handleWebhookEvent } from '../../../../../../server/billing/payment-service';
import { PREMIUM_PLANS, type Plan } from '../../../../../../server/billing/entitlements';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

const OUTCOMES = ['success', 'failure', 'cancel', 'refund'] as const;
type Outcome = (typeof OUTCOMES)[number];

function periodFor(plan: string, now = new Date()): { start: string; end: string } {
  const start = now.toISOString();
  const end = new Date(now.getTime());
  if (plan === 'premium_yearly') end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return { start, end: end.toISOString() };
}

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const adapter = getPaymentAdapter();
  if (adapter.name !== 'sandbox') return jsonError('not_found', 'Симулятор доступен только для sandbox.', 404);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const outcome = String(body.outcome ?? '') as Outcome;
  if (!(OUTCOMES as readonly string[]).includes(outcome)) return jsonError('validation', 'Неизвестный исход оплаты.', 400);
  const requestedPlan = String(body.plan ?? 'premium_monthly');
  if (outcome === 'success' && !PREMIUM_PLANS.has(requestedPlan as Plan)) return jsonError('validation', 'Неизвестный тариф.', 400);
  const family = await ensureFamily(db, auth.parentId);

  // Последняя подписка семьи (для cancel/refund/failure); для success — новая.
  const last = await db.query(
    `SELECT provider_subscription_id, plan FROM subscriptions
     WHERE family_id = $1 AND provider = 'sandbox'
     ORDER BY created_at DESC LIMIT 1`,
    [family.id],
  );
  const subscriptionId =
    outcome === 'success' || !last.rows.length
      ? `sb_sub_${randomUUID().slice(0, 18)}`
      : String(last.rows[0].provider_subscription_id);
  // cancel/failure/refund относятся к СУЩЕСТВУЮЩЕЙ подписке — её план и сохраняем в событии.
  const plan = outcome === 'success' || !last.rows.length
    ? requestedPlan
    : String(last.rows[0].plan);

  const period = periodFor(plan);
  const payload: Record<string, unknown> =
    outcome === 'success'
      ? {
          provider_event_id: `sb_evt_${randomUUID()}`,
          type: 'subscription.activated',
          data: {
            customer_id: sandboxCustomerFor(family.id),
            subscription_id: subscriptionId,
            plan,
            status: 'active',
            period,
            cancel_at_period_end: false,
          },
        }
      : outcome === 'failure'
        ? {
            provider_event_id: `sb_evt_${randomUUID()}`,
            type: 'invoice.payment_failed',
            data: {
              customer_id: sandboxCustomerFor(family.id),
              subscription_id: subscriptionId,
              plan,
              status: 'past_due',
              period,
              cancel_at_period_end: false,
            },
          }
        : outcome === 'cancel'
          ? {
              provider_event_id: `sb_evt_${randomUUID()}`,
              type: 'subscription.cancel_scheduled',
              data: {
                customer_id: sandboxCustomerFor(family.id),
                subscription_id: subscriptionId,
                plan,
                status: 'active',
                period,
                cancel_at_period_end: true,
              },
            }
          : {
              provider_event_id: `sb_evt_${randomUUID()}`,
              type: 'payment.refunded',
              data: {
                customer_id: sandboxCustomerFor(family.id),
                subscription_id: subscriptionId,
                plan: 'free',
                status: 'canceled',
                period,
                cancel_at_period_end: false,
              },
            };

  const raw = JSON.stringify(payload);
  // Полный цикл «провайдера»: подпись → проверка → нормализация → применение.
  const signature = (adapter as SandboxPaymentAdapter).sign(raw);
  if (!adapter.verifySignature(raw, signature)) return jsonError('internal', 'Симулятор: подпись не сходится.', 500);
  const event = adapter.normalize(raw);
  if (!event) return jsonError('internal', 'Симулятор: событие не нормализовано.', 500);
  await db.query(
    `INSERT INTO webhook_events (provider, provider_event_id, payload, status)
     VALUES ($1, $2, $3::jsonb, 'received')
     ON CONFLICT (provider, provider_event_id) DO NOTHING`,
    [adapter.name, event.providerEventId, raw],
  );
  const result = await handleWebhookEvent(db, adapter.name, event);
  if (!result.ok) {
    await db.query(
      `UPDATE webhook_events SET status = 'failed', processed_at = now()
       WHERE provider = $1 AND provider_event_id = $2`,
      [adapter.name, event.providerEventId],
    );
    return jsonError('validation', result.error, 400);
  }
  await db.query(
    `UPDATE webhook_events SET status = 'processed', processed_at = now()
     WHERE provider = $1 AND provider_event_id = $2`,
    [adapter.name, event.providerEventId],
  );
  return jsonOk({ ok: true, outcome, type: event.type, subscription_id: subscriptionId });
}
