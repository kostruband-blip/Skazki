// /api/v1/family/children/:id — изменение/удаление детского профиля (PR-04).
// Обязательная серверная проверка принадлежности: чужой профиль → 404 без раскрытия.
import { getAuthContext } from '../../../../../../server/auth/context';
import {
  ensureFamily, getChildProfileOwned, updateChildProfile, deleteChildProfile,
  validateChildInput, type ChildInput,
} from '../../../../../../server/family/service';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const family = await ensureFamily(db, auth.parentId);
  // проверка до валидации: чужой/несуществующий профиль → 404
  const existing = await getChildProfileOwned(db, family.id, id);
  if (!existing) return jsonError('not_found', 'Профиль не найден.', 404);
  const input: Partial<ChildInput> = {};
  if (body.display_name !== undefined) {
    input.displayName = typeof body.display_name === 'string' && body.display_name.trim() ? body.display_name.trim() : null;
  }
  if (body.age_group !== undefined) input.ageGroup = String(body.age_group);
  if (body.preferred_language !== undefined) input.preferredLanguage = String(body.preferred_language);
  if (body.preferred_voice !== undefined) input.preferredVoice = typeof body.preferred_voice === 'string' ? body.preferred_voice : null;
  if (body.preferred_hero !== undefined) input.preferredHero = typeof body.preferred_hero === 'string' ? body.preferred_hero : null;
  if (body.preferred_world !== undefined) input.preferredWorld = typeof body.preferred_world === 'string' ? body.preferred_world : null;
  const check = validateChildInput({
    displayName: input.displayName ?? existing.displayName,
    ageGroup: input.ageGroup ?? existing.ageGroup,
    preferredLanguage: input.preferredLanguage ?? existing.preferredLanguage,
  });
  if (check) return jsonError('validation', check, 400);
  const updated = await updateChildProfile(db, family.id, id, input);
  return jsonOk({
    child: {
      id: updated!.id,
      display_name: updated!.displayName,
      age_group: updated!.ageGroup,
      preferred_language: updated!.preferredLanguage,
      preferred_voice: updated!.preferredVoice,
      preferred_hero: updated!.preferredHero,
      preferred_world: updated!.preferredWorld,
    },
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  const removed = await deleteChildProfile(db, family.id, id);
  if (!removed) return jsonError('not_found', 'Профиль не найден.', 404);
  return jsonOk({ ok: true });
}
