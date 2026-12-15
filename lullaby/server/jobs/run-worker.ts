// CLI-запуск воркера очереди: npm run jobs:run (один проход; запускать по cron).
// Пример crontab: 17 * * * * cd /app/lullaby && npm run jobs:run >> /var/log/lullaby-jobs.log 2>&1
// Это НЕ демон и НЕ микросервис — требование MASTER §12 (без микросервисов без необходимости).
import { getDb, closeDb } from '../db/pool';
import { runWorkerOnce } from './worker';

async function main(): Promise<void> {
  const db = getDb();
  if (!db) {
    console.error('DATABASE_URL не задан — воркер не может работать с очередью.');
    process.exit(1);
  }
  const concurrency = Number(process.env.JOBS_CONCURRENCY ?? 2);
  const result = await runWorkerOnce(db, {
    concurrency: Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 2,
  });
  console.log(`jobs:run enqueued=${result.enqueued} claimed=${result.claimed} done=${result.done} failed=${result.failed}`);
  await closeDb();
  process.exit(result.failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('jobs:run ошибка:', err instanceof Error ? err.message : err);
  process.exit(1);
});
