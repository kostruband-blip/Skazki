// POST /api/v1/admin/retention/cleanup — запуск очистки по срокам хранения
// (ЭТАП 11, data-retention): аккаунты с истёкшей квотой отмены + старая аналитика.
// Доступ ТОЛЬКО администраторам; каждое удаление журналируется в audit_logs.
import { requireAdmin, isAdmin } from '../../../../../../server/admin/service';
import { purgeDueAccounts, DELETION_GRACE_DAYS } from '../../../../../../server/family/deletion';
import { cleanupAnalytics, ANALYTICS_RETENTION_MONTHS } from '../../../../../../server/analytics/retention';
import { requireDb, isDb, jsonOk } from '../../../../../../server/auth/http';

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const admin = await requireAdmin(db, req);
  if (!isAdmin(admin)) return admin;
  const purgedAccounts = await purgeDueAccounts(db);
  const purgedAnalytics = await cleanupAnalytics(db);
  await db.query(
    `INSERT INTO audit_logs (family_id, action, resource_type, resource_id)
     VALUES (NULL, 'admin.retention.cleanup', 'system', $1)`,
    [`accounts=${purgedAccounts},analytics=${purgedAnalytics}`],
  );
  return jsonOk({
    ok: true,
    purged_accounts: purgedAccounts,
    purged_analytics_events: purgedAnalytics,
    grace_days: DELETION_GRACE_DAYS,
    analytics_retention_months: ANALYTICS_RETENTION_MONTHS,
  });
}
