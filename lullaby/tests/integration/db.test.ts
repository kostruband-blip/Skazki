// tests/integration/db.test.ts — ИНТЕГРАЦИОННЫЕ тесты БД на настоящем PostgreSQL
// (embedded-postgres — реальный бинарь postgres 17, не mock). PR-02, MASTER §14:
// для критичных операций нужны реальные интеграционные тесты с тестовой инфраструктурой.
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55432;
let epg: EmbeddedPostgres;
let db: pg.Client;
let dataDir: string;

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-db-test-'));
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
  await epg.createDatabase('lullaby_test');
  db = new pg.Client({
    host: '127.0.0.1',
    port: PORT,
    user: 'postgres',
    password: 'lullaby-test',
    database: 'lullaby_test',
  });
  await db.connect();
}, { timeout: 120_000 });

after(async () => {
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

test('DB: миграции 0001–0012 применяются, schema_migrations учитывает версии', async () => {
  const res = await applyMigrations(db);
  assert.equal(res.appliedNow.length, 12, `ожидалось 12 миграций: ${JSON.stringify(res)}`);
  const { rows } = await db.query('SELECT version FROM schema_migrations ORDER BY version');
  assert.equal(rows.length, 12);
  assert.ok(rows[0].version.startsWith('0001_'));
  assert.ok(rows[10].version.startsWith('0011_'));
});

test('DB: повторное применение идемпотентно (0 новых)', async () => {
  const res = await applyMigrations(db);
  assert.equal(res.appliedNow.length, 0);
  assert.equal(res.skipped.length, 12);
});

test('DB: созданы все таблицы + schema_migrations', async () => {
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`,
  );
  const names = rows.map((r) => r.table_name as string);
  for (const t of [
    'parent_accounts', 'families', 'family_members', 'child_profiles', 'stories',
    'audio_assets', 'series', 'series_episodes', 'favorites', 'playback_position',
    'subscriptions', 'usage_ledger', 'consent_records', 'webhook_events', 'schema_migrations',
    'auth_sessions', 'auth_tokens', 'auth_login_attempts', 'analytics_events',
  ]) {
    assert.ok(names.includes(t), `нет таблицы ${t}: ${names.join(', ')}`);
  }
  // audit_logs — партиционированная родительская таблица (table_type = BASE TABLE тоже)
  assert.ok(names.includes('audit_logs'), 'нет audit_logs');
  // партиции: 12 месячных + default
  const parts = await db.query(
    `SELECT inhrelid::regclass::text AS p FROM pg_inherits WHERE inhparent = 'audit_logs'::regclass`,
  );
  assert.ok(parts.rows.length >= 13, `партиций audit_logs: ${parts.rows.length}`);
});

// --- вспомогательные сиды для проверки констрейнтов ---
async function seedFamily() {
  const u = await db.query(
    `INSERT INTO parent_accounts (email) VALUES ($1) RETURNING id`,
    [`parent-${Math.random().toString(36).slice(2)}@test.local`],
  );
  const f = await db.query(`INSERT INTO families (owner_user_id) VALUES ($1) RETURNING id`, [u.rows[0].id]);
  return { parentId: u.rows[0].id as string, familyId: f.rows[0].id as string };
}

async function seedStory(familyId: string, clientId: string | null) {
  return db.query(
    `INSERT INTO stories (family_id, client_id, title, text, language, topic)
     VALUES ($1, $2, 'Тест', 'Текст сказки', 'ru', 'kind') RETURNING id`,
    [familyId, clientId],
  );
}

test('DB: UNIQUE(family_id, client_id) в stories — идемпотентность синхронизации', async () => {
  const { familyId } = await seedFamily();
  await seedStory(familyId, 'client-1');
  await assert.rejects(() => seedStory(familyId, 'client-1'), /duplicate key|23505/);
  // другой family_id — тот же client_id допустим
  const b = await seedFamily();
  await seedStory(b.familyId, 'client-1');
});

test('DB: CHECK stories — family_id NULL допустим только с is_library', async () => {
  await assert.rejects(
    () => db.query(`INSERT INTO stories (title, text, language, topic) VALUES ('Т','Т','ru','kind')`),
    /23514|check/i,
  );
  await db.query(
    `INSERT INTO stories (title, text, language, topic, is_library) VALUES ('Т','Т','ru','kind', true)`,
  );
});

test('DB: ENUM-типы отклоняют недопустимые значения', async () => {
  const { familyId } = await seedFamily();
  await assert.rejects(
    () => db.query(`INSERT INTO child_profiles (family_id, age_group) VALUES ($1, '9-12')`, [familyId]),
    /22P02|invalid input/i,
  );
  await db.query(`INSERT INTO child_profiles (family_id, age_group) VALUES ($1, '4-5')`, [familyId]);
});

test('DB: UNIQUE(provider, provider_subscription_id) и (provider, provider_event_id)', async () => {
  const { familyId } = await seedFamily();
  await db.query(
    `INSERT INTO subscriptions (family_id, provider, provider_subscription_id, plan, status)
     VALUES ($1, 'stripe', 'sub_1', 'free', 'active')`, [familyId],
  );
  await assert.rejects(
    () => db.query(
      `INSERT INTO subscriptions (family_id, provider, provider_subscription_id, plan, status)
       VALUES ($1, 'stripe', 'sub_1', 'free', 'active')`, [familyId],
    ), /duplicate key/);
  await db.query(`INSERT INTO webhook_events (provider, provider_event_id, payload) VALUES ('stripe','evt_1','{}')`);
  await assert.rejects(
    () => db.query(`INSERT INTO webhook_events (provider, provider_event_id, payload) VALUES ('stripe','evt_1','{}')`),
    /duplicate key/);
});

test('DB: каскадное удаление семьи удаляет профили/сказки; владелец семьи защищён (RESTRICT)', async () => {
  const { parentId, familyId } = await seedFamily();
  const st = await seedStory(familyId, 'cascade-1');
  await db.query(`INSERT INTO child_profiles (family_id, age_group) VALUES ($1, '2-3')`, [familyId]);
  // удалить parent_accounts владельца нельзя (families.owner_user_id RESTRICT)
  await assert.rejects(() => db.query(`DELETE FROM parent_accounts WHERE id=$1`, [parentId]), /violates foreign key/);
  // удаление семьи каскадно уносит профили и сказки
  await db.query(`DELETE FROM families WHERE id=$1`, [familyId]);
  const s = await db.query(`SELECT id FROM stories WHERE id=$1`, [st.rows[0].id]);
  assert.equal(s.rows.length, 0, 'story должна удалиться каскадом');
  const c = await db.query(`SELECT id FROM child_profiles WHERE family_id=$1`, [familyId]);
  assert.equal(c.rows.length, 0, 'child_profiles должны удалиться каскадом');
});

test('DB: audit_logs — партиционирование работает (вставка прошлого/будущего)', async () => {
  await db.query(
    `INSERT INTO audit_logs (action, resource_type, created_at) VALUES ('test','x', now() - interval '3 months')`,
  );
  await db.query(
    `INSERT INTO audit_logs (action, resource_type, created_at) VALUES ('test','x', now() + interval '3 months')`,
  );
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM audit_logs`);
  assert.ok(rows[0].n >= 2);
});

test('DB: audit_logs НЕ каскадно удаляется при удалении семьи (ON DELETE SET NULL)', async () => {
  const { familyId } = await seedFamily();
  await db.query(`INSERT INTO audit_logs (family_id, action, resource_type) VALUES ($1, 'a', 'x')`, [familyId]);
  await db.query(`DELETE FROM families WHERE id=$1`, [familyId]);
  const { rows } = await db.query(
    `SELECT family_id FROM audit_logs WHERE action='a' ORDER BY id DESC LIMIT 1`,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].family_id, null, 'family_id должен стать NULL, запись сохранена');
});

test('DB: UNIQUE(story_id, params_hash) в audio_assets (повторная озвучка не дублируется)', async () => {
  const { familyId } = await seedFamily();
  const st = await seedStory(familyId, 'audio-1');
  const sid = st.rows[0].id as string;
  const ins = `INSERT INTO audio_assets (story_id, storage_key, voice, language, speed, checksum, params_hash)
               VALUES ($1, 'k', 'nova', 'ru', 1.0, 'sha', 'ph')`;
  await db.query(ins, [sid]);
  await assert.rejects(() => db.query(ins, [sid]), /duplicate key/);
});

test('DB: down-скрипты откатывают схему полностью', async () => {
  const res = await applyMigrations(db, { down: true });
  assert.equal(res.downgraded.length, 1, 'за вызов откатывается одна миграция');
  // откатим оставшиеся: количество миграций не зашито в тест — откат идёт до конца
  for (let i = 0; i < 50; i++) {
    const step = await applyMigrations(db, { down: true });
    if (step.downgraded.length === 0) break;
  }
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('parent_accounts','stories','audit_logs')`,
  );
  assert.equal(rows.length, 0, `таблицы остались: ${JSON.stringify(rows)}`);
  // и миграции применимы заново
  const again = await applyMigrations(db);
  assert.equal(again.appliedNow.length, 12);
});
