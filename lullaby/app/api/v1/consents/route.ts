// /api/v1/consents — родительские согласия (ЭТАП 11, api-contracts §7).
// GET — текущие согласия с версиями политик; POST — выдача согласия.
import { getAuthContext } from '../../../../server/auth/context';
import { ensureFamily } from '../../../../server/family/service';
import {
  listConsents,
  grantConsent,
  isValidConsentType,
  CURRENT_POLICY_VERSION,
} from '../../../../server/privacy/consents';
import { requireDb, isDb, jsonError, jsonOk, readJson } from '../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const family = await ensureFamily(db, auth.parentId);
  const consents = await listConsents(db, family.id);
  return jsonOk({ consents, policy_version: CURRENT_POLICY_VERSION });
}

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const body = await readJson(req);
  if (!body) return jsonError('validation', 'Некорректный JSON.', 400);
  const type = String(body.consent_type ?? '');
  if (!isValidConsentType(type)) return jsonError('validation', 'Неизвестный тип согласия.', 400);
  if (body.granted !== true) return jsonError('validation', 'Согласие подтверждается значением granted: true.', 400);
  const policyVersion = typeof body.policy_version === 'string' && body.policy_version.trim()
    ? body.policy_version.trim()
    : CURRENT_POLICY_VERSION;
  const family = await ensureFamily(db, auth.parentId);
  const consent = await grantConsent(db, family.id, type, policyVersion);
  return jsonOk({ consent }, { status: 201 });
}
