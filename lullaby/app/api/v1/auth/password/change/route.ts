// POST /api/v1/auth/password/change — смена пароля (PR-03, CSRF).
// Старый пароль обязателен; остальные сессии отзываются (текущая остаётся).
import { changePassword } from '../../../../../../server/auth/accounts';
import { getAuthContext } from '../../../../../../server/auth/context';
import { revokeAllSessions, parseCookies, checkCsrf } from '../../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const cookies = parseCookies(req.headers.get('cookie'));
  if (!checkCsrf(cookies, req.headers.get('x-csrf-token'))) return jsonError('forbidden', 'CSRF-проверка не пройдена.', 403);
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  const oldPassword = body && typeof body.old === 'string' ? body.old : '';
  const newPassword = body && typeof body.new === 'string' ? body.new : '';
  const result = await changePassword(db, ctx.parentId, oldPassword, newPassword);
  if (result === 'validation') return jsonError('validation', 'Новый пароль не проходит проверку (8–256 символов).', 400);
  if (result === 'invalid_old') return jsonError('auth', 'Текущий пароль неверен.', 400);
  await revokeAllSessions(db, ctx.parentId, ctx.session.id);
  return jsonOk({ ok: true });
}
