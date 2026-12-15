// DELETE /api/v1/auth/account — запрос удаления аккаунта (PR-03, CSRF; ЭТАП 11).
// Отложенное удаление: квота отмены 30 дней (data-retention.md §2.3), сессии отзываются;
// письмо содержит ссылку отмены (/account/restore). Hard-delete выполняется очисткой
// (POST /api/v1/admin/retention/cleanup или плановым заданием).
import { requestAccountDeletion } from '../../../../../server/auth/accounts';
import { getAuthContext } from '../../../../../server/auth/context';
import { getMailer } from '../../../../../server/auth/mailer';
import { createRestoreToken } from '../../../../../server/family/deletion';
import { revokeAllSessions, parseCookies, checkCsrf, clearSessionCookieValue } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function DELETE(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const cookies = parseCookies(req.headers.get('cookie'));
  if (!checkCsrf(cookies, req.headers.get('x-csrf-token'))) return jsonError('forbidden', 'CSRF-проверка не пройдена.', 403);
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const acc = await db.query(`SELECT email FROM parent_accounts WHERE id = $1`, [ctx.parentId]);
  await requestAccountDeletion(db, ctx.parentId);
  const token = await createRestoreToken(db, ctx.parentId);
  if (acc.rows.length) {
    await getMailer().send({
      to: String(acc.rows[0].email),
      subject: 'Сонный шёпот — удаление аккаунта',
      body:
        `Получен запрос на удаление аккаунта. Данные будут удалены безвозвратно через 30 дней.\n` +
        `Отменить удаление: /account/restore?token=${token}\n` +
        `Ссылка действует 30 дней.`,
    });
  }
  await revokeAllSessions(db, ctx.parentId);
  return jsonOk({ ok: true }, { status: 200, headers: { 'Set-Cookie': clearSessionCookieValue() } });
}
