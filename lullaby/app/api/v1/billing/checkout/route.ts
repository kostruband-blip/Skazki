// POST /api/v1/billing/checkout — создание оплаты (ЭТАП 8, api-contracts §6).
// URL создаёт СЕРВЕР через платёжный адаптер; секреты провайдера в браузер не попадают.
// Планы берутся из каталога тарифов; реальный провайдер — только после решения владельца.
import { getAuthContext } from '../../../../../server/auth/context';
import { ensureFamily } from '../../../../../server/family/service';
import { getPaymentAdapter } from '../../../../../server/billing/payment-adapter';
import { PREMIUM_PLANS, type Plan } from '../../../../../server/billing/entitlements';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const plan = String(body.plan ?? '');
  if (!PREMIUM_PLANS.has(plan as Plan)) return jsonError('validation', 'Неизвестный тариф.', 400);
  const family = await ensureFamily(db, auth.parentId);
  const adapter = getPaymentAdapter();
  const { checkoutUrl, sandbox } = adapter.createCheckout({
    familyId: family.id,
    plan,
    successUrl: '/account?billing=success',
    cancelUrl: '/account?billing=cancel',
  });
  return jsonOk({ checkout_url: checkoutUrl, plan, sandbox });
}
