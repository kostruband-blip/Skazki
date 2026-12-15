// GET /api/v1/entitlements — тариф и лимиты семьи (PR-07, api-contracts.md §3).
// Сервер — единственный источник истины о плане (MASTER §7.3).
import { getAuthContext } from '../../../../server/auth/context';
import { ensureFamily } from '../../../../server/family/service';
import { getEntitlement } from '../../../../server/billing/entitlements';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, ctx.parentId);
  const e = await getEntitlement(db, family.id);
  return jsonOk({
    plan: e.plan,
    premium: e.premium,
    limits: {
      stories_per_week: e.limits.storiesPerWeek,
      max_story_length: e.limits.maxStoryLength,
      voices: e.limits.voices,
      child_profiles: e.limits.childProfiles,
      cloud_library_stories: e.limits.cloudLibraryStories,
      personal_series: e.limits.personalSeries,
    },
    used: {
      stories_this_week: e.used.storiesThisWeek,
      child_profiles: e.used.childProfiles,
      cloud_library_stories: e.used.cloudLibraryStories,
    },
    reset_at: e.resetAt,
    subscription: e.subscription
      ? {
          status: e.subscription.status,
          current_period_end: e.subscription.currentPeriodEnd,
          cancel_at_period_end: e.subscription.cancelAtPeriodEnd,
        }
      : null,
  });
}
