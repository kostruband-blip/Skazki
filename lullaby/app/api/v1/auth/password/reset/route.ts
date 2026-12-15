// POST /api/v1/auth/password/reset — установка нового пароля по токену (PR-03).
// Все активные сессии отзываются.
import { resetPassword } from '../../../../../../server/auth/accounts';
import { revokeAllSessions } from '../../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  const token = body && typeof body.token === 'string' ? body.token : '';
  const password = body && typeof body.password === 'string' ? body.password : '';
  if (!token || !password) return jsonError('validation', 'Нужны token и password.', 400);
  const result = await resetPassword(db, token, password);
  if (result === 'validation') return jsonError('validation', 'Пароль не проходит проверку (8–256 символов).', 400);
  if (result === 'invalid_token') return jsonError('validation', 'Недействительный или использованный токен.', 400);
  // все сессии пользователя отзываются (пароль сменился)
  await revokeAllSessions(db, result.parentId);
  return jsonOk({ ok: true });
}
