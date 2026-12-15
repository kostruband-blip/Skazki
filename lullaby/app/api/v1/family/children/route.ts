// /api/v1/family/children — детские профили (PR-04, MASTER §3.2).
// Имя ребёнка необязательно (псевдонимы); family_id берётся ИЗ СЕССИИ, не из тела.
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily, addChildProfile, getChildProfiles, validateChildInput, type ChildInput } from '../../../../../server/family/service';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../server/auth/http';

function childJson(c: { id: string; displayName: string | null; ageGroup: string; preferredLanguage: string; preferredVoice: string | null; preferredHero: string | null; preferredWorld: string | null }) {
  return {
    id: c.id,
    display_name: c.displayName,
    age_group: c.ageGroup,
    preferred_language: c.preferredLanguage,
    preferred_voice: c.preferredVoice,
    preferred_hero: c.preferredHero,
    preferred_world: c.preferredWorld,
  };
}

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, ctx.parentId);
  const children = await getChildProfiles(db, family.id);
  return jsonOk({ children: children.map(childJson) });
}

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const input: ChildInput = {
    displayName: typeof body.display_name === 'string' && body.display_name.trim() ? body.display_name.trim() : null,
    ageGroup: typeof body.age_group === 'string' ? body.age_group : '',
    preferredLanguage: typeof body.preferred_language === 'string' ? body.preferred_language : undefined,
    preferredVoice: typeof body.preferred_voice === 'string' ? body.preferred_voice : null,
    preferredHero: typeof body.preferred_hero === 'string' ? body.preferred_hero : null,
    preferredWorld: typeof body.preferred_world === 'string' ? body.preferred_world : null,
  };
  const err = validateChildInput(input);
  if (err) return jsonError('validation', err, 400);
  const family = await ensureFamily(db, ctx.parentId);
  const child = await addChildProfile(db, family.id, input);
  return jsonOk({ child: childJson(child) }, { status: 201 });
}
