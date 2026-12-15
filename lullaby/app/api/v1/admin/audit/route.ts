// GET /api/v1/admin/audit — журнал аудита с фильтрами (ЭТАП 9, api-contracts §8).
// Доступ ТОЛЬКО администраторам. В ответе нет email/имён — только псевдонимные id.
import { requireAdmin, isAdmin, adminAudit } from '../../../../../server/admin/service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const admin = await requireAdmin(db, req);
  if (!isAdmin(admin)) return admin;
  const url = new URL(req.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0);
  const action = url.searchParams.get('action')?.trim() || undefined;
  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  const from = fromRaw ? new Date(fromRaw) : undefined;
  const to = toRaw ? new Date(toRaw) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    return jsonError('validation', 'Некорректный диапазон дат.', 400);
  }
  const result = await adminAudit(db, { action, from, to, limit, offset });
  return jsonOk({ audit: result.rows, total: result.total, limit, offset });
}
