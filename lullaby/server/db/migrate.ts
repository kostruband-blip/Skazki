// server/db/migrate.ts — применение SQL-миграций (PR-02, database-schema.md §4).
// Запуск: npm run db:migrate [-- --down] (компилируется test:compile → .test-dist).
//   DATABASE_URL обязателен. Каждая миграция — в отдельной транзакции; глобальный
//   advisory lock защищает от параллельного применения. Учёт — таблица schema_migrations.
// Идемпотентность: уже применённые миграции пропускаются; SQL миграций идемпотентен.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

// SQL-файлы лежат в исходниках (tsc их не копирует): ищем и рядом с __dirname
// (запуск из исходников), и по пути от .test-dist обратно к server/db/migrations.
const MIGRATIONS_DIR = [
  path.join(__dirname, 'migrations'),
  path.join(__dirname, '../../../server/db/migrations'),
].find((p) => existsSync(p)) as string;
const LOCK_KEY = 72641009; // фиксированный ключ advisory lock для миграций lullaby

interface MigrationResult {
  appliedNow: string[];
  skipped: string[];
  downgraded: string[];
}

interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export async function applyMigrations(db: Queryable, opts: { down?: boolean } = {}): Promise<MigrationResult> {
  const { down = false } = opts;
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const all = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  const upFiles = all.filter((f) => !f.endsWith('.down.sql'));
  const { rows } = await db.query('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map((r) => String(r.version)));
  const result: MigrationResult = { appliedNow: [], skipped: [], downgraded: [] };

  if (down) {
    // Откат последней применённой миграции (один шаг за вызов)
    const last = upFiles.filter((f) => applied.has(f)).pop();
    if (!last) return result;
    const downName = last.replace(/\.sql$/, '.down.sql');
    const sql = await readFile(path.join(MIGRATIONS_DIR, downName), 'utf8');
    await db.query('BEGIN');
    try {
      await db.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
      await db.query(sql);
      await db.query('DELETE FROM schema_migrations WHERE version = $1', [last]);
      await db.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
      await db.query('COMMIT');
      result.downgraded.push(last);
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    }
    return result;
  }

  for (const file of upFiles) {
    if (applied.has(file)) {
      result.skipped.push(file);
      continue;
    }
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.query('BEGIN');
    try {
      await db.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
      await db.query(sql);
      await db.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      await db.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
      await db.query('COMMIT');
      result.appliedNow.push(file);
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    }
  }
  return result;
}

// CLI: node .test-dist/server/db/migrate.js [--down]
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL не задан — миграции применять некуда.');
    process.exit(1);
  }
  const pg = await import('pg');
  const db = new pg.default.Client({ connectionString: url });
  await db.connect();
  try {
    const res = await applyMigrations(db, { down: process.argv.includes('--down') });
    console.log(JSON.stringify(res, null, 2));
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
