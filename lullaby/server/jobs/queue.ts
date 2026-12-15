// Очередь длительных задач (ЭТАП 12, MASTER §12): «очереди, контроль параллельности,
// идемпотентность, наблюдаемость» — в той же БД, без микросервисов.
//
// Идемпотентность: dedupe_key UNIQUE — повторная постановка задачи не создаёт дубликатов.
// Контроль параллельности: FOR UPDATE SKIP LOCKED + locked_until — воркеры не берут одну
// задачу; «зависшая» (воркер упал) освобождается по истечении блокировки.
// Приватность: payload — только операционные параметры, БЕЗ детских/персональных данных.
import type { Pool } from 'pg';

export interface Job {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
  status: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  max_attempts: number;
  run_at: Date;
  locked_until: Date | null;
  dedupe_key: string | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
  finished_at: Date | null;
}

export interface JobStats {
  queued: number;
  running: number;
  done: number;
  failed: number;
  oldest_queued_seconds: number;
}

function mapJob(row: Record<string, unknown>): Job {
  return {
    id: Number(row.id),
    kind: String(row.kind),
    payload: (row.payload as Record<string, unknown>) ?? {},
    status: row.status as Job['status'],
    attempts: Number(row.attempts),
    max_attempts: Number(row.max_attempts),
    run_at: row.run_at as Date,
    locked_until: (row.locked_until as Date | null) ?? null,
    dedupe_key: (row.dedupe_key as string | null) ?? null,
    last_error: (row.last_error as string | null) ?? null,
    created_at: row.created_at as Date,
    updated_at: row.updated_at as Date,
    finished_at: (row.finished_at as Date | null) ?? null,
  };
}

/**
 * Постановка задачи. При заданном dedupe_key повторная постановка идемпотентна:
 * возвращает enqueued=false и id уже существующей задачи.
 */
export async function enqueueJob(
  db: Pool,
  kind: string,
  opts: {
    payload?: Record<string, unknown>;
    dedupeKey?: string;
    runAt?: Date;
    maxAttempts?: number;
  } = {},
): Promise<{ id: number | null; enqueued: boolean }> {
  const { rows } = await db.query(
    `INSERT INTO app_jobs (kind, payload, dedupe_key, run_at, max_attempts)
     VALUES ($1, $2::jsonb, $3, $4, $5)
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id`,
    [
      kind,
      JSON.stringify(opts.payload ?? {}),
      opts.dedupeKey ?? null,
      opts.runAt ?? new Date(),
      opts.maxAttempts ?? 3,
    ],
  );
  if (rows.length > 0) return { id: Number(rows[0].id), enqueued: true };
  const existing = opts.dedupeKey
    ? await db.query(`SELECT id FROM app_jobs WHERE dedupe_key = $1`, [opts.dedupeKey])
    : { rows: [] as Array<Record<string, unknown>> };
  return { id: existing.rows.length > 0 ? Number(existing.rows[0].id) : null, enqueued: false };
}

/**
 * Захват готовых задач: queued с наступившим run_at, а также «зависшие» running
 * (воркер упал, блокировка истекла — задача не теряется). FOR UPDATE SKIP LOCKED:
 * параллельные воркеры получают РАЗНЫЕ задачи. Захваченная задача — running с
 * блокировкой на lockMs; attempts увеличивается на каждом захвате.
 */
export async function claimDueJobs(
  db: Pool,
  opts: { limit?: number; lockMs?: number; now?: Date } = {},
): Promise<Job[]> {
  const limit = opts.limit ?? 5;
  const lockMs = opts.lockMs ?? 60_000;
  const now = opts.now ?? new Date();
  const { rows } = await db.query(
    `WITH due AS (
       SELECT id FROM app_jobs
       WHERE status IN ('queued', 'running') AND run_at <= $1
         AND (locked_until IS NULL OR locked_until < $1)
       ORDER BY run_at
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     UPDATE app_jobs j
     SET status = 'running',
         locked_until = $1::timestamptz + make_interval(secs => $3),
         attempts = j.attempts + 1,
         updated_at = $1::timestamptz
     FROM due
     WHERE j.id = due.id
     RETURNING j.*`,
    [now, limit, lockMs / 1000],
  );
  return rows.map(mapJob);
}

/** Успешное завершение задачи. */
export async function completeJob(db: Pool, id: number, now = new Date()): Promise<void> {
  await db.query(
    `UPDATE app_jobs
     SET status = 'done', finished_at = $2, locked_until = NULL, updated_at = $2
     WHERE id = $1`,
    [id, now],
  );
}

/**
 * Ошибка выполнения. До max_attempts задача возвращается в очередь с экспоненциальной
 * задержкой (retryDelayMs × attempts); после — статус failed (без бесконечных повторов).
 */
export async function failJob(
  db: Pool,
  job: Pick<Job, 'id' | 'attempts' | 'max_attempts'>,
  error: string,
  opts: { retryDelayMs?: number; now?: Date } = {},
): Promise<'retry' | 'failed'> {
  const retryDelayMs = opts.retryDelayMs ?? 60_000;
  const now = opts.now ?? new Date();
  const message = error.slice(0, 500);
  if (job.attempts >= job.max_attempts) {
    await db.query(
      `UPDATE app_jobs
       SET status = 'failed', last_error = $2, finished_at = $3, locked_until = NULL, updated_at = $3
       WHERE id = $1`,
      [job.id, message, now],
    );
    return 'failed';
  }
  await db.query(
    `UPDATE app_jobs
     SET status = 'queued', last_error = $2, locked_until = NULL, updated_at = $3,
         run_at = $3::timestamptz + make_interval(secs => $4)
     WHERE id = $1`,
    [job.id, message, now, (retryDelayMs / 1000) * job.attempts],
  );
  return 'retry';
}

/** Агрегаты очереди для наблюдаемости (admin-панель).
 * oldest_queued_seconds — сколько старейшая готовная задача ЖДЁТ (с момента run_at). */
export async function jobStats(db: Pool, now = new Date()): Promise<JobStats> {
  const [counts, oldest] = await Promise.all([
    db.query(`SELECT status, count(*)::int AS n FROM app_jobs GROUP BY status`),
    db.query(
      `SELECT coalesce(GREATEST(EXTRACT(EPOCH FROM ($1::timestamptz - min(run_at))), 0), 0)::int AS s
       FROM app_jobs WHERE status = 'queued'`,
      [now],
    ),
  ]);
  const by: Record<string, number> = { queued: 0, running: 0, done: 0, failed: 0 };
  for (const r of counts.rows) by[String(r.status)] = Number(r.n);
  return {
    queued: by.queued,
    running: by.running,
    done: by.done,
    failed: by.failed,
    oldest_queued_seconds: Number(oldest.rows[0].s),
  };
}
