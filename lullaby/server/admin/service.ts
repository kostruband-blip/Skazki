// Административная статистика (ЭТАП 9, MASTER §9.3, api-contracts §8).
// Доступ — ТОЛЬКО администраторам: email родителя должен входить в ADMIN_EMAILS
// (список на сервере). Без настроенного списка админов нет — роуты отвечают 403.
// Ответы — агрегаты без персональных и детских данных.
import type { Pool } from 'pg';
import { getAuthContext } from '../auth/context';
import { jsonError } from '../auth/http';
import { jobStats, type JobStats } from '../jobs/queue';

export interface AdminContext {
  parentId: string;
  email: string;
}

export function adminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || '';
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Как requireDb/isDb: либо контекст администратора, либо готовый ответ 401/403. */
export async function requireAdmin(db: Pool, req: Request): Promise<AdminContext | Response> {
  const auth = await getAuthContext(db, req);
  if (!auth) return jsonError('auth', 'Нет активной сессии.', 401);
  const { rows } = await db.query(`SELECT email FROM parent_accounts WHERE id = $1`, [auth.parentId]);
  const email = rows.length ? String(rows[0].email).toLowerCase() : '';
  if (!email || !adminEmails().has(email)) {
    return jsonError('forbidden', 'Доступ только администраторам.', 403);
  }
  return { parentId: auth.parentId, email };
}

export function isAdmin(x: AdminContext | Response): x is AdminContext {
  return !(x instanceof Response);
}

export interface AdminStats {
  families: { total: number; active_30d: number };
  accounts: { total: number; last_7d: number; last_30d: number };
  stories: {
    total: number;
    last_7d: number;
    last_30d: number;
    by_language: Record<string, number>;
    by_topic: Record<string, number>;
  };
  audio: { assets: number; total_bytes: number };
  subscriptions: Record<string, number>;
  analytics: Record<string, number>;
  costs: { total_usd: number; by_operation: Record<string, number> };
  errors: { failed_webhooks: number; failed_logins_24h: number };
  storage: { db_bytes: number; top_tables: Array<{ table: string; total_bytes: number }> };
  jobs: JobStats;
}

function mapCounts(rows: Array<Record<string, unknown>>, keyField: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r[keyField])] = Number(r.n);
  return out;
}

export async function adminStats(db: Pool, now = new Date()): Promise<AdminStats> {
  const since7 = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const since30 = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const since24 = new Date(now.getTime() - 24 * 3600 * 1000);
  const [
    familiesTotal,
    familiesActive,
    accounts,
    storiesTotal,
    stories7,
    stories30,
    storiesByLang,
    storiesByTopic,
    audioAgg,
    subs,
    analytics,
    costsByOp,
    costsTotal,
    failedWebhooks,
    failedLogins,
  ] = await Promise.all([
    db.query(`SELECT count(*)::int AS n FROM families`),
    db.query(
      `SELECT count(DISTINCT family_id)::int AS n FROM (
         SELECT family_id FROM stories WHERE created_at > $1
         UNION SELECT s.family_id FROM audio_assets a JOIN stories s ON s.id = a.story_id WHERE a.created_at > $1
         UNION SELECT family_id FROM playback_position WHERE updated_at > $1
       ) active`,
      [since30],
    ),
    db.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE created_at > $1)::int AS last7,
              count(*) FILTER (WHERE created_at > $2)::int AS last30
       FROM parent_accounts WHERE deletion_requested_at IS NULL`,
      [since7, since30],
    ),
    db.query(`SELECT count(*)::int AS n FROM stories WHERE deleted_at IS NULL`),
    db.query(`SELECT count(*)::int AS n FROM stories WHERE deleted_at IS NULL AND created_at > $1`, [since7]),
    db.query(`SELECT count(*)::int AS n FROM stories WHERE deleted_at IS NULL AND created_at > $1`, [since30]),
    db.query(`SELECT language, count(*)::int AS n FROM stories WHERE deleted_at IS NULL GROUP BY language`),
    db.query(`SELECT topic, count(*)::int AS n FROM stories WHERE deleted_at IS NULL GROUP BY topic`),
    db.query(`SELECT count(*)::int AS n, coalesce(sum(file_size), 0)::bigint AS bytes FROM audio_assets`),
    db.query(`SELECT plan || ':' || status AS k, count(*)::int AS n FROM subscriptions GROUP BY plan, status`),
    db.query(`SELECT event, count(*)::int AS n FROM analytics_events GROUP BY event`),
    db.query(
      `SELECT operation, coalesce(sum(provider_cost), 0)::numeric(12,6) AS n FROM usage_ledger GROUP BY operation`,
    ),
    db.query(`SELECT coalesce(sum(provider_cost), 0)::numeric(12,6) AS n FROM usage_ledger`),
    db.query(`SELECT count(*)::int AS n FROM webhook_events WHERE status = 'failed'`),
    db.query(`SELECT count(*)::int AS n FROM auth_login_attempts WHERE attempted_at > $1`, [since24]),
  ]);
  const a = accounts.rows[0];
  const [dbSize, topTables, jobs] = await Promise.all([
    db.query(`SELECT pg_database_size(current_database())::bigint AS n`),
    db.query(
      `SELECT c.relname AS t, pg_total_relation_size(c.oid)::bigint AS n
       FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE ns.nspname = 'public' AND c.relkind = 'r'
       ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 8`,
    ),
    jobStats(db),
  ]);
  return {
    families: { total: Number(familiesTotal.rows[0].n), active_30d: Number(familiesActive.rows[0].n) },
    accounts: { total: Number(a.total), last_7d: Number(a.last7), last_30d: Number(a.last30) },
    stories: {
      total: Number(storiesTotal.rows[0].n),
      last_7d: Number(stories7.rows[0].n),
      last_30d: Number(stories30.rows[0].n),
      by_language: mapCounts(storiesByLang.rows, 'language'),
      by_topic: mapCounts(storiesByTopic.rows, 'topic'),
    },
    audio: { assets: Number(audioAgg.rows[0].n), total_bytes: Number(audioAgg.rows[0].bytes) },
    subscriptions: mapCounts(subs.rows, 'k'),
    analytics: mapCounts(analytics.rows, 'event'),
    costs: {
      total_usd: Number(costsTotal.rows[0].n),
      by_operation: Object.fromEntries(costsByOp.rows.map((r) => [String(r.operation), Number(r.n)])),
    },
    errors: {
      failed_webhooks: Number(failedWebhooks.rows[0].n),
      failed_logins_24h: Number(failedLogins.rows[0].n),
    },
    storage: {
      db_bytes: Number(dbSize.rows[0].n),
      top_tables: topTables.rows.map((r) => ({ table: String(r.t), total_bytes: Number(r.n) })),
    },
    jobs,
  };
}

export interface AuditRow {
  id: number;
  family_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  created_at: string;
}

export interface AuditQuery {
  action?: string;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}

export async function adminAudit(db: Pool, q: AuditQuery): Promise<{ rows: AuditRow[]; total: number }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.action) {
    params.push(`${q.action}%`);
    where.push(`action LIKE $${params.length}`);
  }
  if (q.from) {
    params.push(q.from);
    where.push(`created_at >= $${params.length}`);
  }
  if (q.to) {
    params.push(q.to);
    where.push(`created_at <= $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  params.push(q.limit, q.offset);
  const [rows, total] = await Promise.all([
    db.query(
      `SELECT id, family_id, action, resource_type, resource_id, created_at
       FROM audit_logs ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    ),
    db.query(`SELECT count(*)::int AS n FROM audit_logs ${whereSql}`, params.slice(0, params.length - 2)),
  ]);
  return {
    rows: rows.rows.map((r) => ({
      id: Number(r.id),
      family_id: r.family_id == null ? null : String(r.family_id),
      action: String(r.action),
      resource_type: String(r.resource_type),
      resource_id: r.resource_id == null ? null : String(r.resource_id),
      created_at: new Date(r.created_at as string).toISOString(),
    })),
    total: Number(total.rows[0].n),
  };
}
