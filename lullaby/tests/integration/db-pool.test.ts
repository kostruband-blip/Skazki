// tests/integration/db-pool.test.ts — интеграционные тесты pool.ts (PR-02).
// Требование MASTER: БД опциональна (local mode продолжает работать без DATABASE_URL).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55433;
let epg: EmbeddedPostgres;
let dataDir: string;
const savedEnv = { ...process.env };

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-db-pool-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port: PORT,
    user: 'postgres',
    password: 'lullaby-test',
    persistent: false,
    initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_pool_test');
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
  process.env.DATABASE_URL = savedEnv.DATABASE_URL;
});

test('pool: без DATABASE_URL getDb() → null (local mode не ломается)', async () => {
  delete process.env.DATABASE_URL;
  const { getDb, closeDb } = await import('../../server/db/pool');
  await closeDb();
  assert.equal(getDb(), null);
});

test('pool: с DATABASE_URL — query/withTransaction работают', async () => {
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_pool_test`;
  const { getDb, query, withTransaction, closeDb } = await import('../../server/db/pool');
  const db = getDb();
  assert.ok(db, 'pool должен создаться');
  // применим миграции через pool
  const { rows } = await db!.query('SELECT 1 AS one');
  assert.equal(rows[0].one, 1);
  // withTransaction: commit
  const v = await withTransaction(async (client) => {
    const r = await client.query('SELECT 2 AS two');
    return r.rows[0].two;
  });
  assert.equal(v, 2);
  // withTransaction: rollback при ошибке
  await assert.rejects(
    withTransaction(async (client) => {
      await client.query(`SELECT set_config('lullaby.test_tx','rolled', false)`);
      throw new Error('boom');
    }),
    /boom/,
  );
  await closeDb();
});

test('pool: query() бросает понятную ошибку без DATABASE_URL', async () => {
  delete process.env.DATABASE_URL;
  const { closeDb, query } = await import('../../server/db/pool');
  await closeDb();
  await assert.rejects(() => query('SELECT 1'), /DATABASE_URL/);
});
