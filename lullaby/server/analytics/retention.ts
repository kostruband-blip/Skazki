// Сроки хранения аналитики (ЭТАП 11, data-retention §1/§6).
// analytics_events — без идентификаторов; удаляются старше retention-периода.
import type { Pool } from 'pg';

export const ANALYTICS_RETENTION_MONTHS = 13; // ПРЕДЛОЖЕНИЕ (data-retention.md) — финал за владельцем

export function analyticsCutoff(now = new Date(), months = ANALYTICS_RETENTION_MONTHS): Date {
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/** Удаление событий старше retention-периода. Возвращает число удалённых строк. */
export async function cleanupAnalytics(
  db: Pool,
  now = new Date(),
  months = ANALYTICS_RETENTION_MONTHS,
): Promise<number> {
  const r = await db.query(`DELETE FROM analytics_events WHERE created_at < $1`, [analyticsCutoff(now, months)]);
  return r.rowCount ?? 0;
}
