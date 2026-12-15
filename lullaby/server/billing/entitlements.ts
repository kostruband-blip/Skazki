// server/billing/entitlements.ts — единый сервис тарифов и прав (PR-07, MASTER §7.3).
// ВСЕ права определяются ТОЛЬКО на сервере: план выводится из подписки в БД
// (обработка webhook — ЭТАП 8), клиентские значения «я Premium»/лимиты игнорируются.
// Лимиты — из docs/cost-model.md (расчёт себестоимости; значения-предложения
// утверждаются владельцем). Здесь они вынесены в конфиг для простого пересчёта.
import type { Pool } from 'pg';

export type Plan = 'free' | 'premium_monthly' | 'premium_yearly';

export interface PlanLimits {
  storiesPerWeek: number;      // генераций сказок
  maxStoryLength: 'medium' | 'long'; // доступные длины
  voices: 'basic' | 'extended';
  childProfiles: number;
  cloudLibraryStories: number; // лимит облачной библиотеки
  personalSeries: boolean;
}

// docs/cost-model.md §2 — предложение, требует утверждения владельца.
export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: {
    storiesPerWeek: 10,
    maxStoryLength: 'medium',
    voices: 'basic',
    childProfiles: 2,
    cloudLibraryStories: 50,
    personalSeries: false,
  },
  premium_monthly: {
    storiesPerWeek: 60,
    maxStoryLength: 'long',
    voices: 'extended',
    childProfiles: 5,
    cloudLibraryStories: 10_000,
    personalSeries: true,
  },
  premium_yearly: {
    storiesPerWeek: 60,
    maxStoryLength: 'long',
    voices: 'extended',
    childProfiles: 5,
    cloudLibraryStories: 10_000,
    personalSeries: true,
  },
};

export const PREMIUM_PLANS: ReadonlySet<Plan> = new Set(['premium_monthly', 'premium_yearly']);

export interface Entitlement {
  plan: Plan;
  premium: boolean;
  limits: PlanLimits;
  used: {
    storiesThisWeek: number;
    childProfiles: number;
    cloudLibraryStories: number;
  };
  resetAt: string; // начало следующей недели (UTC) — сброс недельных лимитов
  subscription: {
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
}

/** Начало следующей недели (пн 00:00 UTC) — момент сброса недельных лимитов. */
export function nextWeekStart(now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay(); // 0=вс … 6=сб
  const daysToMonday = day === 0 ? 1 : 8 - day;
  d.setUTCDate(d.getUTCDate() + daysToMonday);
  return d;
}

/**
 * Определение плана семьи — ИСКЛЮЧИТЕЛЬНО по данным БД (subscriptions).
 * Активная подписка = status active/trialing И период не истёк; отмена в конце
 * периода (cancel_at_period_end) сохраняет Premium ДО конца периода.
 */
export async function resolvePlan(db: Pool, familyId: string, now = new Date()): Promise<{ plan: Plan; subscription: Entitlement['subscription'] }> {
  const { rows } = await db.query(
    `SELECT plan, status, current_period_end, cancel_at_period_end
     FROM subscriptions
     WHERE family_id = $1
     ORDER BY created_at DESC LIMIT 1`,
    [familyId],
  );
  if (!rows.length) return { plan: 'free', subscription: null };
  const r = rows[0];
  const status = String(r.status);
  const periodEnd = r.current_period_end ? new Date(r.current_period_end as string) : null;
  const active =
    (status === 'active' || status === 'trialing') &&
    (periodEnd === null || periodEnd > now) &&
    (PREMIUM_PLANS.has(r.plan as Plan) || status === 'active' || status === 'trialing');
  const plan: Plan = active && PREMIUM_PLANS.has(r.plan as Plan) ? (r.plan as Plan) : 'free';
  return {
    plan,
    subscription: {
      status,
      currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
      cancelAtPeriodEnd: Boolean(r.cancel_at_period_end),
    },
  };
}

/** Полный entitlement семьи (для API и серверных проверок). */
export async function getEntitlement(db: Pool, familyId: string, now = new Date()): Promise<Entitlement> {
  const { plan, subscription } = await resolvePlan(db, familyId, now);
  const weekStart = nextWeekStart(now);
  const weekAgo = new Date(weekStart.getTime() - 7 * 24 * 3600 * 1000);
  const [usage, profiles, stories] = await Promise.all([
    db.query(
      `SELECT count(*)::int AS n FROM usage_ledger
       WHERE family_id = $1 AND operation = 'story_generate' AND created_at >= $2`,
      [familyId, weekAgo],
    ),
    db.query(`SELECT count(*)::int AS n FROM child_profiles WHERE family_id = $1`, [familyId]),
    db.query(
      `SELECT count(*)::int AS n FROM stories WHERE family_id = $1 AND deleted_at IS NULL`,
      [familyId],
    ),
  ]);
  return {
    plan,
    premium: PREMIUM_PLANS.has(plan),
    limits: PLAN_LIMITS[plan],
    used: {
      storiesThisWeek: Number(usage.rows[0].n),
      childProfiles: Number(profiles.rows[0].n),
      cloudLibraryStories: Number(stories.rows[0].n),
    },
    resetAt: weekStart.toISOString(),
    subscription,
  };
}

export type LimitCheck =
  | { ok: true }
  | { ok: false; code: 'limit'; message: string; limit: number; used: number };

/** Проверка лимита ДО операции (серверная, клиентские значения не участвуют). */
export async function checkStoryGeneration(db: Pool, familyId: string, length: string, now = new Date()): Promise<LimitCheck> {
  const e = await getEntitlement(db, familyId, now);
  if (e.used.storiesThisWeek >= e.limits.storiesPerWeek) {
    return {
      ok: false, code: 'limit',
      message: `Лимит генераций на этой неделе исчерпан (${e.limits.storiesPerWeek}). Сброс: ${e.resetAt}.`,
      limit: e.limits.storiesPerWeek, used: e.used.storiesThisWeek,
    };
  }
  if (length === 'long' && e.limits.maxStoryLength !== 'long') {
    return { ok: false, code: 'limit', message: 'Длинные сказки доступны в Premium.', limit: 0, used: 0 };
  }
  return { ok: true };
}

export async function checkChildProfile(db: Pool, familyId: string): Promise<LimitCheck> {
  const e = await getEntitlement(db, familyId);
  if (e.used.childProfiles >= e.limits.childProfiles) {
    return {
      ok: false, code: 'limit',
      message: `Лимит детских профилей (${e.limits.childProfiles}).`,
      limit: e.limits.childProfiles, used: e.used.childProfiles,
    };
  }
  return { ok: true };
}

/**
 * Запись операции в usage_ledger (история расходов семьи; §7.2 «учитывать стоимость
 * каждого вызова»). request_id обеспечивает идемпотентность внешних операций.
 */
export async function recordUsage(
  db: Pool,
  familyId: string,
  operation: string,
  quantity: number,
  unit: 'calls' | 'chars' | 'tokens' | 'seconds',
  providerCost: number | null = null,
  requestId: string | null = null,
): Promise<void> {
  await db.query(
    `INSERT INTO usage_ledger (family_id, operation, quantity, unit, provider_cost, request_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [familyId, operation, quantity, unit, providerCost, requestId],
  );
}
