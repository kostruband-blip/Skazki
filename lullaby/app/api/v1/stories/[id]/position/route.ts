// /api/v1/stories/:id/position — позиция прослушивания (PR-05, §4.1).
import { getAuthContext } from '../../../../../../server/auth/context';
import { ensureFamily } from '../../../../../../server/family/service';
import { getPosition, upsertPosition } from '../../../../../../server/library/service';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const family = await ensureFamily(db, auth.parentId);
  const pos = await getPosition(db, family.id, id);
  if (!pos) return jsonError('not_found', 'Сказка не найдена.', 404);
  return jsonOk({ position_sec: pos.positionSec, finished: pos.finished });
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const positionSec = Number(body.position_sec);
  const finished = body.finished === true;
  const family = await ensureFamily(db, auth.parentId);
  const ok = await upsertPosition(db, family.id, id, positionSec, finished);
  if (!ok) return jsonError('not_found', 'Сказка не найдена или позиция вне диапазона.', 404);
  return jsonOk({ ok: true });
}
