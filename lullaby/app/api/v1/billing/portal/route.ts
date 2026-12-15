// POST /api/v1/billing/portal — управление подпиской (ЭТАП 8, api-contracts §6).
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { getPaymentAdapter } from '../../../../../server/billing/payment-adapter';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, auth.parentId);
  const adapter = getPaymentAdapter();
  const { portalUrl, sandbox } = adapter.createPortal({ familyId: family.id });
  return jsonOk({ portal_url: portalUrl, sandbox });
}
