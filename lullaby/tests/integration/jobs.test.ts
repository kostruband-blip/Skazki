// tests/integration/jobs.test.ts — ИНТЕГРАЦИОННЫЕ тесты очереди задач (ЭТАП 12, MASTER §12).
// Идемпотентность по dedupe_key, контроль параллельности (SKIP LOCKED — параллельные
// воркеры не берут одну задачу; «зависшая» возвращается после истечения блокировки),
// повторы с backoff и статус failed после max_attempts, полный цикл воркера
// (очистка аккаунтов/аналитики) + наблюдаемость (jobStats, audit_logs).
// Каждый сценарий начинает с ЧИСТОЙ очереди (DELETE FROM app_jobs) — изоляция.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';
import {
  enqueueJob,
  claimDueJobs,
  completeJob,
  failJob,
  jobStats,
  type Job,
} from '../../server/jobs/queue';
import {
  runWorkerOnce,
  enqueueDailyRecurring,
  dailyDedupeKey,
  RECURRING_JOBS,
} from '../../server/jobs/worker';
import { withTransaction } from '../../server/db/pool';

const PORT = 55442;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;
let pool: pg.Pool;

const NOW = new Date();

async function resetJobs(): Promise<void> {
  await db.query('DELETE FROM app_jobs');
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-jobs-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_jobs_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_jobs_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_jobs_test`;
  const { getDb } = await import('../../server/db/pool');
  pool = getDb()!;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('JOBS: enqueueJob идемпотентен по dedupe_key (дубликаты не создаются)', async () => {
  await resetJobs();
  const first = await enqueueJob(pool, 'demo_idem', { dedupeKey: 'demo:once' });
  const second = await enqueueJob(pool, 'demo_idem', { dedupeKey: 'demo:once' });
  assert.equal(first.enqueued, true);
  assert.equal(second.enqueued, false, 'повторная постановка — не новая задача');
  assert.equal(second.id, first.id, 'возвращается id уже существующей задачи');
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM app_jobs WHERE dedupe_key = 'demo:once'`);
  assert.equal(rows[0].n, 1);
  // без dedupe_key — всегда новая задача
  const a = await enqueueJob(pool, 'demo_idem');
  const b = await enqueueJob(pool, 'demo_idem');
  assert.ok(a.enqueued && b.enqueued && a.id !== b.id, 'без ключа дедупликации задачи разные');
});

test('JOBS: claimDueJobs берёт задачу в running с блокировкой; «зависшая» возвращается после блокировки', async () => {
  await resetJobs();
  const t0 = new Date(NOW.getTime());
  const { id } = await enqueueJob(pool, 'demo_claim', { runAt: t0 });
  const claimed = await claimDueJobs(pool, { limit: 5, lockMs: 60_000, now: t0 });
  const job = claimed.find((j) => j.id === id);
  assert.ok(job, 'задача захвачена');
  assert.equal(job.status, 'running');
  assert.equal(job.attempts, 1, 'попытка учтена при захвате');

  const again = await claimDueJobs(pool, { limit: 5, lockMs: 60_000, now: t0 });
  assert.ok(!again.some((j) => j.id === id), 'заблокированная задача не берётся повторно');

  const later = new Date(t0.getTime() + 61_000);
  const reclaimed = await claimDueJobs(pool, { limit: 5, lockMs: 60_000, now: later });
  const job2 = reclaimed.find((j) => j.id === id);
  assert.ok(job2, 'после истечения блокировки задача доступна снова (воркер упал — задача не потеряна)');
  assert.equal(job2.attempts, 2);
});

test('JOBS: FOR UPDATE SKIP LOCKED — параллельные воркеры получают РАЗНЫЕ задачи', async () => {
  await resetJobs();
  const t0 = new Date(NOW.getTime());
  await enqueueJob(pool, 'demo_par', { dedupeKey: 'demo:par:1', runAt: t0 });
  await enqueueJob(pool, 'demo_par', { dedupeKey: 'demo:par:2', runAt: t0 });

  let releaseA!: () => void;
  const gateA = new Promise<void>((resolve) => { releaseA = resolve; });
  let claimedA: Job[] = [];
  // Воркер A: захватывает в ОТКРЫТОЙ транзакции и «зависает», не отпуская блокировку строк.
  const txA = withTransaction(async (client) => {
    claimedA = await claimDueJobs(client as unknown as pg.Pool, { limit: 1, now: t0 });
    await gateA;
    return claimedA;
  });
  // Воркер B: работает параллельно и не может взять задачи, залоченные A (SKIP LOCKED).
  const claimedB = await withTransaction(async (client) =>
    claimDueJobs(client as unknown as pg.Pool, { limit: 5, now: t0 }),
  );
  releaseA();
  await txA;

  assert.equal(claimedA.length, 1, 'воркер A взял ровно одну задачу');
  assert.equal(claimedB.length, 1, 'воркер B получил только свободную задачу');
  assert.notEqual(claimedA[0].id, claimedB[0].id, 'задачи не пересекаются');
});

test('JOBS: failJob — повтор с ростом задержки, после max_attempts статус failed', async () => {
  await resetJobs();
  const t0 = new Date(NOW.getTime());
  const { id } = await enqueueJob(pool, 'demo_fail', { runAt: t0, maxAttempts: 3 });

  // попытка 1 → повтор через 60 с
  let [job] = await claimDueJobs(pool, { limit: 5, now: t0 });
  assert.equal(job.id, id);
  assert.equal(await failJob(pool, job, 'ошибка №1', { retryDelayMs: 60_000, now: t0 }), 'retry');
  let row = (await db.query(`SELECT status, attempts, run_at, last_error FROM app_jobs WHERE id = $1`, [id])).rows[0];
  assert.equal(row.status, 'queued');
  assert.equal(row.attempts, 1);
  assert.equal(row.last_error, 'ошибка №1');
  assert.ok(new Date(row.run_at).getTime() >= t0.getTime() + 59_000, 'повтор отложен (backoff)');

  // попытка 2 → повтор через 120 с (задержка растёт с числом попыток)
  const t1 = new Date(t0.getTime() + 61_000);
  [job] = await claimDueJobs(pool, { limit: 5, now: t1 });
  assert.equal(job.attempts, 2);
  assert.equal(await failJob(pool, job, 'ошибка №2', { retryDelayMs: 60_000, now: t1 }), 'retry');
  row = (await db.query(`SELECT status, attempts, run_at FROM app_jobs WHERE id = $1`, [id])).rows[0];
  assert.ok(new Date(row.run_at).getTime() >= t1.getTime() + 119_000, 'задержка выросла (60с × попытка)');

  // попытка 3 (max_attempts=3) → failed, без бесконечных повторов
  const t2 = new Date(t1.getTime() + 121_000);
  [job] = await claimDueJobs(pool, { limit: 5, now: t2 });
  assert.equal(job.attempts, 3);
  assert.equal(await failJob(pool, job, 'ошибка №3', { retryDelayMs: 60_000, now: t2 }), 'failed');
  row = (await db.query(`SELECT status, finished_at, last_error FROM app_jobs WHERE id = $1`, [id])).rows[0];
  assert.equal(row.status, 'failed');
  assert.ok(row.finished_at, 'завершение зафиксировано');
  assert.equal(row.last_error, 'ошибка №3');

  const t3 = new Date(t2.getTime() + 3600_000);
  const none = await claimDueJobs(pool, { limit: 5, now: t3 });
  assert.ok(!none.some((j) => j.id === id), 'failed-задача не выполняется повторно');
});

test('JOBS: completeJob фиксирует завершение (finished_at, блокировка снята)', async () => {
  await resetJobs();
  const { id } = await enqueueJob(pool, 'demo_done', { dedupeKey: 'demo:done' });
  const [job] = await claimDueJobs(pool, { limit: 1 });
  assert.equal(job.id, id);
  await completeJob(pool, job.id);
  const row = (await db.query(`SELECT status, finished_at, locked_until FROM app_jobs WHERE id = $1`, [id])).rows[0];
  assert.equal(row.status, 'done');
  assert.ok(row.finished_at, 'finished_at установлен');
  assert.equal(row.locked_until, null, 'блокировка снята');
});

test('WORKER: полный цикл — очистка аккаунтов и аналитики, audit_logs, идемпотентность суток', async () => {
  await resetJobs();
  // сид: аккаунт с истёкшей квотой отмены (>30 дней), свежий аккаунт, старая и свежая аналитика
  await db.query(`DELETE FROM analytics_events`);
  await db.query(`DELETE FROM parent_accounts WHERE email IN ('due@test.local', 'fresh@test.local')`);
  await db.query(
    `INSERT INTO parent_accounts (email, deletion_requested_at) VALUES ('due@test.local', $1)`,
    [new Date(Date.now() - 31 * 24 * 3600 * 1000)],
  );
  await db.query(`INSERT INTO parent_accounts (email) VALUES ('fresh@test.local')`);
  await db.query(
    `INSERT INTO analytics_events (event, lang, topic, created_at) VALUES ('story_generated', 'ru', 'sleep', $1)`,
    [new Date(Date.now() - 14 * 30 * 24 * 3600 * 1000)],
  );
  await db.query(`INSERT INTO analytics_events (event, lang, topic) VALUES ('story_saved_cloud', 'uk', 'forest')`);

  const result = await runWorkerOnce(pool, { concurrency: 5 });
  assert.equal(result.enqueued, RECURRING_JOBS.length, 'поставлены ежедневные задачи');
  assert.equal(result.claimed, RECURRING_JOBS.length, 'регулярные задачи захвачены');
  assert.equal(result.done, RECURRING_JOBS.length, 'выполнены без ошибок');

  const acc = await db.query(`SELECT email FROM parent_accounts ORDER BY email`);
  assert.deepEqual(acc.rows.map((r) => r.email), ['fresh@test.local'],
    'аккаунт с истёкшей квотой удалён, свежий — нет');
  const ev = await db.query(`SELECT event FROM analytics_events`);
  assert.deepEqual(ev.rows.map((r) => r.event), ['story_saved_cloud'], 'старая аналитика удалена, свежая — нет');

  // статусы задач и журналирование (наблюдаемость)
  const jobs = await db.query(`SELECT kind, status FROM app_jobs WHERE kind = ANY($1)`, [RECURRING_JOBS.map((j) => j.kind)]);
  assert.equal(jobs.rows.length, 2);
  assert.ok(jobs.rows.every((r) => r.status === 'done'), `все регулярные задачи выполнены: ${JSON.stringify(jobs.rows)}`);
  const audit = await db.query(`SELECT action, resource_id FROM audit_logs WHERE action LIKE 'job.%' ORDER BY action`);
  assert.deepEqual(audit.rows.map((r) => r.action), ['job.account_purge', 'job.analytics_retention']);
  assert.ok(String(audit.rows[0].resource_id).includes('purged_accounts=1'));
  assert.ok(String(audit.rows[1].resource_id).includes('purged_analytics_events=1'));

  // идемпотентность суток: повторный проход того же дня не создаёт новых задач
  const again = await runWorkerOnce(pool, { concurrency: 5 });
  assert.equal(again.enqueued, 0, 'ежедневные задачи не дублируются (dedupe_key=kind:YYYY-MM-DD)');
  assert.equal(again.claimed, 0, 'повторно выполнять нечего');
});

test('WORKER: ежедневная постановка — ровно одна задача в сутки на вид; неизвестный kind → failed', async () => {
  await resetJobs();
  const day = new Date('2027-01-05T10:00:00.000Z');
  const day1 = await enqueueDailyRecurring(pool, day);
  const day1again = await enqueueDailyRecurring(pool, new Date('2027-01-05T23:59:00.000Z'));
  const day2 = await enqueueDailyRecurring(pool, new Date('2027-01-06T00:01:00.000Z'));
  assert.equal(day1, RECURRING_JOBS.length, 'поставлены все ежедневные задачи');
  assert.equal(day1again, 0, 'в тот же день — 0 новых');
  assert.equal(day2, RECURRING_JOBS.length, 'на следующий день — снова по одной');
  assert.equal(dailyDedupeKey('account_purge', day), 'account_purge:2027-01-05');

  const { id } = await enqueueJob(pool, 'unknown_kind', { runAt: day, maxAttempts: 1 });
  const r = await runWorkerOnce(pool, { concurrency: 5, now: day });
  assert.equal(r.enqueued, 0, 'за тот же день задачи уже поставлены');
  assert.ok(r.failed >= 1, 'задача без обработчика — ошибка');
  assert.ok(r.done >= 2, 'ежедневные задачи выполнены');
  const row = (await db.query(`SELECT status, last_error FROM app_jobs WHERE id = $1`, [id])).rows[0];
  assert.equal(row.status, 'failed');
  assert.ok(row.last_error.includes('нет обработчика'));
});

test('JOBS: jobStats — наблюдаемость очереди (queued/done/failed, возраст старейшей)', async () => {
  await resetJobs();
  // состояния создаются последовательно: выполненная, с ошибкой, ожидающая
  const tOld = new Date(Date.now() - 2 * 60_000);
  const { id: doneId } = await enqueueJob(pool, 'demo_s_done', { runAt: tOld });
  const [doneJob] = await claimDueJobs(pool, { limit: 1, now: tOld });
  assert.equal(doneJob.id, doneId);
  await completeJob(pool, doneJob.id, tOld);

  const { id: failId } = await enqueueJob(pool, 'demo_s_fail', { runAt: tOld, maxAttempts: 1 });
  const [failJobRow] = await claimDueJobs(pool, { limit: 1, now: tOld });
  assert.equal(failJobRow.id, failId);
  await failJob(pool, failJobRow, 'тестовая ошибка', { now: tOld });

  await enqueueJob(pool, 'demo_wait', { runAt: tOld }); // остаётся в очереди

  const stats = await jobStats(pool);
  assert.equal(stats.queued, 1, 'задача в очереди видна');
  assert.equal(stats.done, 1, 'выполненные учтены');
  assert.equal(stats.failed, 1, 'ошибки учтены');
  assert.ok(stats.oldest_queued_seconds >= 100, `возраст старейшей задачи считается: ${stats.oldest_queued_seconds}`);
});
