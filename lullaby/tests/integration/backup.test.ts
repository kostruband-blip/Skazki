// tests/integration/backup.test.ts — тест восстановления данных (ЭТАП 12, MASTER §12).
// Логический бэкап через COPY (данные переживают полную потерю строк и восстанавливаются).
// Полный pg_dump/pg_restore — операционная процедура (scripts/db-backup.sh, docs/performance.md):
// в CI нет клиентских утилит postgres, поэтому здесь проверяется МЕХАНИКА восстановления ДАННЫХ
// и полный цикл пересоздания схемы миграциями. Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55441;
let epg: EmbeddedPostgres;
let dataDir: string;
let backupDir: string;
let db: pg.Client;

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-bak-test-'));
  backupDir = mkdtempSync(path.join(tmpdir(), 'lullaby-bak-files-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_bak_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_bak_test' });
  await db.connect();
  await applyMigrations(db);
}, { timeout: 120_000 });

after(async () => {
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(backupDir, { recursive: true, force: true });
});

test('BACKUP/RESTORE: COPY-бэкап данных и восстановление после полной потери строк', async () => {
  // сид: семья + сказки + журнал использования
  const u = await db.query(`INSERT INTO parent_accounts (email) VALUES ('bak@test.local') RETURNING id`);
  const f = await db.query(`INSERT INTO families (owner_user_id) VALUES ($1) RETURNING id`, [u.rows[0].id]);
  const fam = f.rows[0].id as string;
  for (let i = 0; i < 5; i++) {
    await db.query(
      `INSERT INTO stories (family_id, client_id, title, text, language, topic) VALUES ($1, $2, $3, 'Текст восстановления', 'ru', 'kind')`,
      [fam, `c${i}`, `Сказка ${i}`],
    );
  }
  await db.query(
    `INSERT INTO usage_ledger (family_id, operation, quantity, unit, provider_cost) VALUES ($1, 'story_generate', 5, 'calls', 0.0035)`,
    [fam],
  );
  const beforeStories = await db.query(`SELECT count(*)::int AS n FROM stories`);
  assert.equal(beforeStories.rows[0].n, 5);

  // бэкап (server-side COPY — postgres работает локально в тестовой среде)
  const storiesFile = path.join(backupDir, 'stories.csv');
  const ledgerFile = path.join(backupDir, 'usage_ledger.csv');
  await db.query(`COPY stories TO '${storiesFile}' WITH CSV HEADER`);
  await db.query(`COPY usage_ledger TO '${ledgerFile}' WITH CSV HEADER`);
  assert.ok(existsSync(storiesFile) && statSync(storiesFile).size > 0, 'файл бэкапа создан');

  // «катастрофа»: полная потеря данных таблиц
  await db.query(`DELETE FROM stories`);
  await db.query(`DELETE FROM usage_ledger`);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM stories`)).rows[0].n, 0);

  // восстановление
  await db.query(`COPY stories FROM '${storiesFile}' WITH CSV HEADER`);
  await db.query(`COPY usage_ledger FROM '${ledgerFile}' WITH CSV HEADER`);

  const afterStories = await db.query(`SELECT title, text FROM stories ORDER BY title`);
  assert.equal(afterStories.rows.length, 5, 'все сказки восстановлены');
  assert.equal(afterStories.rows[0].text, 'Текст восстановления');
  const afterLedger = await db.query(`SELECT quantity, unit FROM usage_ledger`);
  assert.equal(afterLedger.rows.length, 1, 'журнал использования восстановлен');
  assert.equal(afterLedger.rows[0].quantity, 5);
});

test('BACKUP: схема воспроизводима миграциями с нуля после потери БД (полный цикл)', async () => {
  // полная потеря схемы → миграции восстанавливают структуру (данные — из COPY-бэкапа выше)
  await db.query(`DROP SCHEMA public CASCADE`);
  await db.query(`CREATE SCHEMA public`);
  const res = await applyMigrations(db);
  assert.equal(res.appliedNow.length, 12, "все миграции применимы заново");
  const tables = await db.query(
    `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('stories','usage_ledger','analytics_events')`,
  );
  assert.equal(tables.rows[0].n, 3, 'ключевые таблицы пересозданы');
});
