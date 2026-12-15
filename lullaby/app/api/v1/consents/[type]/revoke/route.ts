// POST /api/v1/consents/:type/revoke — отзыв согласия (ЭТАП 11, api-contracts §7).
import { getAuthContext } from '../../../../../../server/auth/context';
import { ensureFamily } from '../../../../../../server/family/service';
import { revokeConsent, isValidConsentType } from '../../../../../../server/privacy/consents';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../../server/auth/http';

export async function POST(req: Request, ctx: { params: Promise<{ type: string }> }): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { type } = await ctx.params;
  if (!isValidConsentType(type)) return jsonError('validation', 'Неизвестный тип согласия.', 400);
  const family = await ensureFamily(db, auth.parentId);
  const revoked = await revokeConsent(db, family.id, type);
  return jsonOk({ ok: true, revoked });
}
