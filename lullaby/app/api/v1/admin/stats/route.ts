// GET /api/v1/admin/stats — агрегаты для администратора (ЭТАП 9, api-contracts §8).
// Доступ ТОЛЬКО администраторам (ADMIN_EMAILS на сервере); ответ — агрегаты
// без персональных и детских данных.
import { requireAdmin, isAdmin, adminStats } from '../../../../../server/admin/service';
import { requireDb, isDb, jsonOk } from '../../../../../server/auth/http';

export async function GET(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const admin = await requireAdmin(db, req);
  if (!isAdmin(admin)) return admin;
  const stats = await adminStats(db);
  return jsonOk({ stats });
}
