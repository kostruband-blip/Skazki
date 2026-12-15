// DELETE /api/v1/auth/account — запрос удаления аккаунта (PR-03, CSRF, MASTER §3.1).
// Отложенное удаление (кrenция 30 дней, data-retention.md §2.3); все сессии отзываются.
import { requestAccountDeletion } from '../../../../../server/auth/accounts';
import { getAuthContext } from '../../../../../server/auth/context';
import { revokeAllSessions, parseCookies, checkCsrf, clearSessionCookieValue } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function DELETE(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const cookies = parseCookies(req.headers.get('cookie'));
  if (!checkCsrf(cookies, req.headers.get('x-csrf-token'))) return jsonError('forbidden', 'CSRF-проверка не пройдена.', 403);
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  await requestAccountDeletion(db, ctx.parentId);
  await revokeAllSessions(db, ctx.parentId);
  return jsonOk({ ok: true }, { status: 200, headers: { 'Set-Cookie': clearSessionCookieValue() } });
}
