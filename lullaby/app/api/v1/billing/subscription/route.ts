// GET /api/v1/billing/subscription — статус подписки семьи (ЭТАП 8, api-contracts §6).
// План выводится ТОЛЬКО из данных сервера (см. entitlements.ts).
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { resolvePlan, PREMIUM_PLANS } from '../../../../../server/billing/entitlements';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, auth.parentId);
  const { rows } = await db.query(
    `SELECT provider, provider_subscription_id, plan, status, current_period_end, cancel_at_period_end
     FROM subscriptions WHERE family_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [family.id],
  );
  const { plan, subscription } = await resolvePlan(db, family.id);
  return jsonOk({
    plan,
    premium: PREMIUM_PLANS.has(plan),
    subscription: subscription
      ? {
          provider: String(rows[0]?.provider ?? ''),
          status: subscription.status,
          plan: String(rows[0]?.plan ?? plan),
          current_period_end: subscription.currentPeriodEnd,
          cancel_at_period_end: subscription.cancelAtPeriodEnd,
        }
      : null,
  });
}
