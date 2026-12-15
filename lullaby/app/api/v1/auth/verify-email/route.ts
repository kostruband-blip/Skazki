// POST /api/v1/auth/verify-email — подтверждение email одноразовым токеном (PR-03).
import { verifyEmail } from '../../../../../server/auth/accounts';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  const token = body && typeof body.token === 'string' ? body.token : '';
  if (!token) return jsonError('validation', 'Не передан токен.', 400);
  const parentId = await verifyEmail(db, token);
  if (!parentId) return jsonError('validation', 'Недействительный или использованный токен.', 400);
  await db.query(`UPDATE parent_accounts SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1`, [parentId]);
  return jsonOk({ ok: true });
}
