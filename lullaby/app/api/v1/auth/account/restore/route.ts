// POST /api/v1/auth/account/restore — отмена удаления аккаунта по ссылке из письма
// (ЭТАП 11, data-retention §2.3: квота отмены 30 дней). Сессии при этом возвращаются
// после обычного входа.
import { restoreAccount } from '../../../../../../server/family/deletion';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const body = await readJson(req);
  const token = body && typeof body.token === 'string' ? body.token : '';
  if (!token) return jsonError('validation', 'Не передан токен.', 400);
  const ok = await restoreAccount(db, token);
  if (!ok) return jsonError('validation', 'Недействительная или использованная ссылка.', 400);
  return jsonOk({ ok: true });
}
