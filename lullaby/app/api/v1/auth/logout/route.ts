// POST /api/v1/auth/logout — отзыв текущей сессии (PR-03, CSRF).
import { getAuthContext } from '../../../../../server/auth/context';
import { revokeSession, parseCookies, checkCsrf, clearSessionCookieValue, SESSION_COOKIE } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const cookies = parseCookies(req.headers.get('cookie'));
  if (!checkCsrf(cookies, req.headers.get('x-csrf-token'))) return jsonError('forbidden', 'CSRF-проверка не пройдена.', 403);
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  await revokeSession(db, ctx.session.id);
  return jsonOk({ ok: true }, { status: 200, headers: { 'Set-Cookie': clearSessionCookieValue() } });
}
