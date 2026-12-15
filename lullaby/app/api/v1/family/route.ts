// GET /api/v1/family — семья текущего пользователя (PR-04, api-contracts.md §3).
import { getAuthContext } from '../../../../server/auth/context';
import { ensureFamily, getChildProfiles } from '../../../../server/family/service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, ctx.parentId);
  const children = await getChildProfiles(db, family.id);
  return jsonOk({
    family: { id: family.id, owner_user_id: family.ownerUserId },
    children: children.map((c) => ({
      id: c.id,
      display_name: c.displayName,
      age_group: c.ageGroup,
      preferred_language: c.preferredLanguage,
      preferred_voice: c.preferredVoice,
      preferred_hero: c.preferredHero,
      preferred_world: c.preferredWorld,
    })),
  });
}
