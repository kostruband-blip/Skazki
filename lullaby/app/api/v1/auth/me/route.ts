// GET /api/v1/auth/me — текущий родитель по сессии (PR-03/UI кабинета).
import { getAuthContext } from '../../../../../server/auth/context';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const ctx = await getAuthContext(db, req);
  if (!ctx) return jsonError('auth', 'Нет активной сессии.', 401);
  const { rows } = await db.query(
    `SELECT email, email_verified_at, deletion_requested_at FROM parent_accounts WHERE id = $1`,
    [ctx.parentId],
  );
  if (!rows.length) return jsonError('auth', 'Аккаунт не найден.', 401);
  return jsonOk({
    parent: {
      id: ctx.parentId,
      email: rows[0].email,
      email_verified: rows[0].email_verified_at !== null,
      deletion_requested: rows[0].deletion_requested_at !== null,
    },
  });
}
