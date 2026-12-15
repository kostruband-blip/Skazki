// Воркер очереди задач (ЭТАП 12, MASTER §12).
// Один проход = постановка ежедневных задач (идемпотентно по dedupe_key=kind:YYYY-MM-DD)
// + выполнение готовых. Запуск по расписанию (cron): npm run jobs:run — это скрипт в той же
// кодовой базе, НЕ микросервис и НЕ демон (требование MASTER §12: без микросервисов).
// Параллельность ограничена opts.concurrency (по умолчанию 2); SKIP LOCKED в очереди
// исключает двойное выполнение даже при нескольких воркерах/инстансах.
import type { Pool } from 'pg';
import { purgeDueAccounts } from '../family/deletion';
import { cleanupAnalytics } from '../analytics/retention';
import {
  enqueueJob,
  claimDueJobs,
  completeJob,
  failJob,
  type Job,
} from './queue';

export type JobHandler = (db: Pool, payload: Record<string, unknown>) => Promise<string>;

/** Реестр обработчиков. Каждый — идемпотентная операция (повтор безопасен). */
export const JOB_HANDLERS: Record<string, JobHandler> = {
  account_purge: async (db) => `purged_accounts=${await purgeDueAccounts(db)}`,
  analytics_retention: async (db) => `purged_analytics_events=${await cleanupAnalytics(db)}`,
};

/** Ежедневные регулярные задачи (очистка по срокам хранения — data-retention). */
export const RECURRING_JOBS: Array<{ kind: string }> = [
  { kind: 'account_purge' },
  { kind: 'analytics_retention' },
];

/** Ключ идемпотентности «одна задача в день на вид» (UTC). */
export function dailyDedupeKey(kind: string, now = new Date()): string {
  return `${kind}:${now.toISOString().slice(0, 10)}`;
}

/** Постановка ежедневных задач (run_at = now — задача готова к выполнению сразу). */
export async function enqueueDailyRecurring(db: Pool, now = new Date()): Promise<number> {
  let enqueued = 0;
  for (const j of RECURRING_JOBS) {
    const r = await enqueueJob(db, j.kind, { dedupeKey: dailyDedupeKey(j.kind, now), runAt: now });
    if (r.enqueued) enqueued++;
  }
  return enqueued;
}

export interface WorkerResult {
  enqueued: number;
  claimed: number;
  done: number;
  failed: number;
}

/**
 * Один проход воркера: постановка ежедневных задач → захват готовых → выполнение.
 * Успешное выполнение журналируется в audit_logs (наблюдаемость); ошибка — в app_jobs.last_error
 * с повтором (backoff) до max_attempts.
 */
export async function runWorkerOnce(
  db: Pool,
  opts: { concurrency?: number; lockMs?: number; retryDelayMs?: number; now?: Date } = {},
): Promise<WorkerResult> {
  const now = opts.now ?? new Date();
  const concurrency = opts.concurrency ?? 2;
  const enqueued = await enqueueDailyRecurring(db, now);
  const jobs = await claimDueJobs(db, { limit: concurrency, lockMs: opts.lockMs, now });
  const result: WorkerResult = { enqueued, claimed: jobs.length, done: 0, failed: 0 };

  for (const job of jobs) {
    const outcome = await runJob(db, job, opts.retryDelayMs, now);
    if (outcome === 'done') result.done++;
    else result.failed++;
  }
  return result;
}

/** Выполнение одной задачи с журналированием. Возвращает итог для учёта. */
async function runJob(
  db: Pool,
  job: Job,
  retryDelayMs: number | undefined,
  now: Date,
): Promise<'done' | 'failed'> {
  const handler = JOB_HANDLERS[job.kind];
  if (!handler) {
    await failJob(db, job, `нет обработчика для kind=${job.kind}`, { retryDelayMs, now });
    return 'failed';
  }
  try {
    const summary = await handler(db, job.payload);
    await completeJob(db, job.id, now);
    await db.query(
      `INSERT INTO audit_logs (family_id, action, resource_type, resource_id)
       VALUES (NULL, $1, 'system', $2)`,
      [`job.${job.kind}`, summary],
    );
    return 'done';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await failJob(db, job, message, { retryDelayMs, now });
    return 'failed';
  }
}
