// POST /api/v1/auth/login — вход родителя (PR-03). Троттлинг перебора — server/auth/accounts.ts.
import { loginParent } from '../../../../../server/auth/accounts';
import { createSession, sessionCookieValue, csrfCookieValue, newSessionToken } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk, readJson, clientIp, cookiesHeaders } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return jsonError('validation', 'Укажите email и пароль.', 400);
  const result = await loginParent(db, email, password, clientIp(req));
  if (!result.ok) {
    return result.code === 'locked'
      ? jsonError('limit', 'Слишком много попыток входа. Попробуйте позже.', 429)
      : jsonError('auth', 'Неверный email или пароль.', 401);
  }
  const csrf = newSessionToken();
  const { token } = await createSession(db, result.parent.id, req.headers.get('user-agent'));
  return jsonOk(
    { ok: true, parent: { id: result.parent.id, email: result.parent.email, email_verified: result.parent.emailVerified } },
    { status: 200, headers: cookiesHeaders(sessionCookieValue(token), csrfCookieValue(csrf)) },
  );
}
