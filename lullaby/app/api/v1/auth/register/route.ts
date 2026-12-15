// POST /api/v1/auth/register — регистрация родителя (PR-03, api-contracts.md §2).
import { registerParent } from '../../../../../server/auth/accounts';
import { createFamily } from '../../../../../server/family/service';
import { getMailer } from '../../../../../server/auth/mailer';
import { createSession, sessionCookieValue, csrfCookieValue, newSessionToken, CSRF_COOKIE } from '../../../../../server/auth/sessions';
import { requireDb, isDb, jsonError, jsonOk, readJson, cookiesHeaders } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const result = await registerParent(db, email, password);
  if (!result.ok) {
    return jsonError(result.code, result.message, result.code === 'conflict' ? 409 : 400);
  }
  await getMailer().send({
    to: email,
    subject: 'Сонный шёпот — подтвердите email',
    body: `Подтвердите email, перейдя по ссылке:\n/account/verify?token=${result.verifyToken}\nСсылка действует 24 часа.`,
  });
  const csrf = newSessionToken();
  await createFamily(db, result.parentId); // семейный аккаунт создаётся сразу (MASTER §3.2)
  const { token } = await createSession(db, result.parentId, req.headers.get('user-agent'));
  return jsonOk(
    { ok: true },
    {
      status: 201,
      headers: cookiesHeaders(sessionCookieValue(token), csrfCookieValue(csrf)),
    },
  );
}
