// Платёжный адаптер (ЭТАП 8, MASTER §8). Логика НЕ привязана к поставщику:
// интерфейс PaymentAdapter реализует sandbox-провайдер; реальный провайдер
// (по стране регистрации) — РЕШЕНИЕ ВЛАДЕЛЬЦА и подключается отдельной
// реализацией того же интерфейса (см. docs/payments.md).
// Секрет подписи webhook живёт ТОЛЬКО на сервере (PAYMENTS_WEBHOOK_SECRET).
import crypto from 'node:crypto';

export const BILLING_EVENT_TYPES = [
  'subscription.activated',
  'subscription.updated',
  'subscription.cancel_scheduled',
  'subscription.canceled',
  'subscription.expired',
  'invoice.payment_failed',
  'payment.refunded',
] as const;
export type BillingEventType = (typeof BILLING_EVENT_TYPES)[number];

export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'expired'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export interface NormalizedBillingEvent {
  providerEventId: string;
  type: BillingEventType;
  data: {
    customerId: string;
    subscriptionId: string;
    plan: string;
    status: SubscriptionStatus | null;
    period: { start: string | null; end: string | null };
    cancelAtPeriodEnd: boolean;
  };
}

export interface CheckoutInput {
  familyId: string;
  plan: string;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentAdapter {
  readonly name: string;
  /** Имя заголовка с подписью запроса провайдера. */
  readonly signatureHeader: string;
  /** Проверка подписи raw-тела. Без настроенного секрета — всегда false (fail closed). */
  verifySignature(rawBody: string, signatureHeader: string | null): boolean;
  /** Нормализация формата провайдера к универсальному событию; null — некорректный payload. */
  normalize(rawBody: string): NormalizedBillingEvent | null;
  createCheckout(input: CheckoutInput): { checkoutUrl: string; sandbox: boolean };
  createPortal(input: { familyId: string }): { portalUrl: string; sandbox: boolean };
}

/** Секрет подписи webhook. Отсутствие секрета = проверка подписи невозможна. */
export function webhookSecret(): string | null {
  const s = process.env.PAYMENTS_WEBHOOK_SECRET;
  return s && s.length >= 16 ? s : null;
}

// --- sandbox-провайдер -------------------------------------------------------

export const SANDBOX_CUSTOMER_PREFIX = 'sb_cus_';

/** customer_id sandbox-провайдера: кодирует семью (для реального провайдера — маппинг в БД). */
export function sandboxCustomerFor(familyId: string): string {
  return `${SANDBOX_CUSTOMER_PREFIX}${familyId}`;
}

export function familyFromSandboxCustomer(customerId: string): string | null {
  if (!customerId.startsWith(SANDBOX_CUSTOMER_PREFIX)) return null;
  const id = customerId.slice(SANDBOX_CUSTOMER_PREFIX.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

const SIGNATURE_TOLERANCE_SEC = 300;

/** Подпись sandbox: `t=<unix>,v1=<hmac-sha256("<t>.<body>")>` (схема в стиле Stripe). */
export function signSandboxBody(rawBody: string, secret: string, atSec = Math.floor(Date.now() / 1000)): string {
  const mac = crypto.createHmac('sha256', secret).update(`${atSec}.${rawBody}`).digest('hex');
  return `t=${atSec},v1=${mac}`;
}

function verifySandboxSignature(rawBody: string, header: string | null, secret: string | null): boolean {
  if (!secret || !header) return false;
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header.trim());
  if (!m) return false;
  const t = Number(m[1]);
  if (!Number.isFinite(t) || Math.abs(Math.floor(Date.now() / 1000) - t) > SIGNATURE_TOLERANCE_SEC) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(m[2], 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

interface RawWebhookPayload {
  provider_event_id?: unknown;
  type?: unknown;
  data?: unknown;
}

export class SandboxPaymentAdapter implements PaymentAdapter {
  readonly name = 'sandbox';
  readonly signatureHeader = 'x-payment-signature';

  verifySignature(rawBody: string, signatureHeader: string | null): boolean {
    return verifySandboxSignature(rawBody, signatureHeader, webhookSecret());
  }

  /** Подпись (для симулятора провайдера и тестов; секрет не покидает сервер/тесты). */
  sign(rawBody: string, atSec?: number): string {
    const secret = webhookSecret();
    if (!secret) throw new Error('PAYMENTS_WEBHOOK_SECRET is not configured');
    return signSandboxBody(rawBody, secret, atSec);
  }

  normalize(rawBody: string): NormalizedBillingEvent | null {
    let parsed: RawWebhookPayload;
    try {
      parsed = JSON.parse(rawBody) as RawWebhookPayload;
    } catch {
      return null;
    }
    const providerEventId = typeof parsed.provider_event_id === 'string' ? parsed.provider_event_id.trim() : '';
    const type = parsed.type;
    if (!providerEventId || providerEventId.length > 200) return null;
    if (typeof type !== 'string' || !(BILLING_EVENT_TYPES as readonly string[]).includes(type)) return null;
    const data = (parsed.data ?? {}) as Record<string, unknown>;
    const customerId = typeof data.customer_id === 'string' ? data.customer_id.trim() : '';
    const subscriptionId = typeof data.subscription_id === 'string' ? data.subscription_id.trim() : '';
    if (!customerId || !subscriptionId || customerId.length > 200 || subscriptionId.length > 200) return null;
    const plan = typeof data.plan === 'string' ? data.plan.trim() : '';
    const rawStatus = typeof data.status === 'string' ? data.status.trim() : '';
    const status = (SUBSCRIPTION_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as SubscriptionStatus)
      : null;
    const periodRaw = (data.period ?? {}) as Record<string, unknown>;
    const start = typeof periodRaw.start === 'string' && periodRaw.start ? periodRaw.start : null;
    const end = typeof periodRaw.end === 'string' && periodRaw.end ? periodRaw.end : null;
    return {
      providerEventId,
      type: type as BillingEventType,
      data: {
        customerId,
        subscriptionId,
        plan,
        status,
        period: { start, end },
        cancelAtPeriodEnd: data.cancel_at_period_end === true,
      },
    };
  }

  createCheckout(input: CheckoutInput): { checkoutUrl: string; sandbox: boolean } {
    const q = new URLSearchParams({ plan: input.plan, family: input.familyId });
    return { checkoutUrl: `/account?checkout=sandbox&${q.toString()}`, sandbox: true };
  }

  createPortal(input: { familyId: string }): { portalUrl: string; sandbox: boolean } {
    const q = new URLSearchParams({ family: input.familyId });
    return { portalUrl: `/account?portal=sandbox&${q.toString()}`, sandbox: true };
  }
}

/**
 * Фабрика адаптера. PAYMENTS_PROVIDER=sandbox (по умолчанию). Реальный провайдер
 * подключается только после выбора владельцем — до тех пор используется sandbox.
 */
export function getPaymentAdapter(): PaymentAdapter {
  const provider = (process.env.PAYMENTS_PROVIDER || 'sandbox').toLowerCase();
  if (provider !== 'sandbox') {
    throw new Error(`Платёжный провайдер "${provider}" не подтверждён владельцем. Доступен только sandbox.`);
  }
  return new SandboxPaymentAdapter();
}
