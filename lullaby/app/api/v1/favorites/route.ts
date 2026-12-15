// /api/v1/favorites — избранное (PR-05, api-contracts.md §4).
import { getAuthContext } from '../../../../server/auth/context';
import { ensureFamily } from '../../../../server/family/service';
import { toggleFavorite, listFavorites } from '../../../../server/library/service';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, ctx.parentId);
  const url = new URL(req.url);
  const childId = url.searchParams.get('child_profile_id');
  if (!childId) return jsonError('validation', 'Укажите child_profile_id.', 400);
  const ids = await listFavorites(db, family.id, childId);
  return jsonOk({ story_ids: ids });
}

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const family = await ensureFamily(db, ctx.parentId);
  const storyId = String(body.story_id ?? '');
  const childId = body.child_profile_id == null ? null : String(body.child_profile_id);
  const result = await toggleFavorite(db, family.id, childId, storyId);
  if (!result) return jsonError('not_found', 'Сказка или профиль не найдены.', 404);
  return jsonOk({ status: result });
}
