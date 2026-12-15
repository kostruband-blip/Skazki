// Применение платёжных событий (ЭТАП 8, MASTER §8, api-contracts §6).
// Обработка: upsert Subscription → (entitlement пересчитывается при чтении) → AuditLog.
// Повторное применение безопасно (upsert по provider+provider_subscription_id).
import type { Pool } from 'pg';
import {
  familyFromSandboxCustomer,
  type NormalizedBillingEvent,
  type SubscriptionStatus,
} from './payment-adapter';

export type ApplyResult =
  | { ok: true; subscriptionId: string; familyId: string }
  | { ok: false; error: string };

function mapStatus(event: NormalizedBillingEvent): SubscriptionStatus {
  switch (event.type) {
    case 'subscription.activated':
    case 'subscription.updated':
      return event.data.status ?? 'active';
    case 'subscription.cancel_scheduled':
      return 'active';
    case 'subscription.canceled':
    case 'payment.refunded':
      return 'canceled';
    case 'subscription.expired':
      return 'expired';
    case 'invoice.payment_failed':
      return 'past_due';
    default:
      return 'active';
  }
}

/** Семья по customer_id провайдера: сначала маппинг из БД, затем sandbox-кодирование. */
export async function resolveFamilyForCustomer(db: Pool, provider: string, customerId: string): Promise<string | null> {
  const mapped = await db.query(
    `SELECT family_id FROM subscriptions
     WHERE provider = $1 AND provider_customer_id = $2
     ORDER BY created_at DESC LIMIT 1`,
    [provider, customerId],
  );
  if (mapped.rows.length) return String(mapped.rows[0].family_id);
  if (provider === 'sandbox') {
    const familyId = familyFromSandboxCustomer(customerId);
    if (familyId) {
      const fam = await db.query(`SELECT id FROM families WHERE id = $1`, [familyId]);
      if (fam.rows.length) return familyId;
    }
  }
  return null;
}

export async function handleWebhookEvent(db: Pool, provider: string, event: NormalizedBillingEvent): Promise<ApplyResult> {
  const familyId = await resolveFamilyForCustomer(db, provider, event.data.customerId);
  if (!familyId) return { ok: false, error: 'Неизвестный клиент платежей (customer_id).' };

  // cancel_scheduled требует существующей подписки — иначе нечего отменять;
  // план при отмене НЕ меняется (сохраняем существующий).
  const status = mapStatus(event);
  let plan = event.type === 'payment.refunded' || event.type === 'subscription.expired'
    ? 'free'
    : (event.data.plan || 'premium_monthly');
  if (event.type === 'subscription.cancel_scheduled') {
    const existing = await db.query(
      `SELECT id, plan FROM subscriptions WHERE provider = $1 AND provider_subscription_id = $2`,
      [provider, event.data.subscriptionId],
    );
    if (!existing.rows.length) return { ok: false, error: 'Подписка для отмены не найдена.' };
    plan = String(existing.rows[0].plan);
  }
  const periodStart = event.data.period.start ? new Date(event.data.period.start) : null;
  const periodEnd = event.data.period.end ? new Date(event.data.period.end) : null;
  if ((periodStart && Number.isNaN(periodStart.getTime())) || (periodEnd && Number.isNaN(periodEnd.getTime()))) {
    return { ok: false, error: 'Некорректный период подписки.' };
  }

  const upsert = await db.query(
    `INSERT INTO subscriptions
       (family_id, provider, provider_customer_id, provider_subscription_id, plan, status,
        current_period_start, current_period_end, cancel_at_period_end)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (provider, provider_subscription_id) DO UPDATE SET
       plan = EXCLUDED.plan,
       status = EXCLUDED.status,
       current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       provider_customer_id = EXCLUDED.provider_customer_id,
       updated_at = now()
     RETURNING id`,
    [
      familyId,
      provider,
      event.data.customerId,
      event.data.subscriptionId,
      plan,
      status,
      periodStart,
      periodEnd,
      event.data.cancelAtPeriodEnd,
    ],
  );
  const subscriptionId = String(upsert.rows[0].id);
  await db.query(`UPDATE families SET subscription_id = $1 WHERE id = $2`, [subscriptionId, familyId]);
  await db.query(
    `INSERT INTO audit_logs (family_id, action, resource_type, resource_id)
     VALUES ($1, $2, 'subscription', $3)`,
    [familyId, `billing.${event.type}`, subscriptionId],
  );
  return { ok: true, subscriptionId, familyId };
}
