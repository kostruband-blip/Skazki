// DELETE /api/v1/auth/sessions/:id — отзыв сессии (PR-03, CSRF; только свои сессии).
import { getAuthContext } from '../../../../../../server/auth/context';
import { revokeSession, parseCookies, checkCsrf } from '../../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../../server/auth/http';

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const cookies = parseCookies(req.headers.get('cookie'));
  if (!checkCsrf(cookies, req.headers.get('x-csrf-token'))) return jsonError('forbidden', 'CSRF-проверка не пройдена.', 403);
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { id } = await ctx.params;
  // принадлежность сессии пользователю — обязательная проверка (изоляция)
  const { rows } = await db.query(`SELECT id FROM auth_sessions WHERE id = $1 AND parent_id = $2`, [id, auth.parentId]);
  if (!rows.length) return jsonError('not_found', 'Сессия не найдена.', 404);
  await revokeSession(db, id);
  return jsonOk({ ok: true });
}
