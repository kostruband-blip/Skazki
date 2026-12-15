// POST /api/v1/auth/password/forgot — запрос сброса пароля (PR-03).
// Ответ всегда 204: существование аккаунта не раскрывается.
import { requestPasswordReset } from '../../../../../../server/auth/accounts';
import { getMailer } from '../../../../../../server/auth/mailer';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  const email = body && typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email) return jsonError('validation', 'Укажите email.', 400);
  const token = await requestPasswordReset(db, email);
  if (token) {
    await getMailer().send({
      to: email,
      subject: 'Сонный шёпот — сброс пароля',
      body: `Сброс пароля по ссылке (действует 1 час):\n/account/reset?token=${token}\nЕсли вы не запрашивали сброс — просто игнорируйте письмо.`,
    });
  }
  return jsonOk({ ok: true });
}
