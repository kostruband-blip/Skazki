// server/db/pool.ts — подключение к PostgreSQL (PR-02).
// БД ОПЦИОНАЛЬНА: приложение продолжает работать в локальном режиме (localStorage),
// если DATABASE_URL не задан — getDb() возвращает null. Никакие существующие модули
// не зависят от этого слоя до PR-03+.
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

let pool: Pool | null = null;

/** Возвращает pool или null (local mode без БД). */
export function getDb(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Защита от «зависших» запросов (ЭТАП 12): долгий запрос — ошибка, а не деградация.
      statement_timeout: 30_000,
      query_timeout: 35_000,
      // SSL определяется connection string (sslmode=require у внешних провайдеров)
    });
  }
  return pool;
}

/** Помогает закрыть pool (тесты, graceful shutdown). */
export async function closeDb(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/** Выполняет fn в транзакции; при ошибке — ROLLBACK. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const db = getDb();
  if (!db) throw new Error('DATABASE_URL не задан: работа с БД недоступна в local mode');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/** Удобный запрос через pool (для простых сценариев). */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<T[]> {
  const db = getDb();
  if (!db) throw new Error('DATABASE_URL не задан: работа с БД недоступна в local mode');
  const res = await db.query<T>(text, params as never[]);
  return res.rows;
}
