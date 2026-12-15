// tests/integration/auth.test.ts — ИНТЕГРАЦИОННЫЕ тесты авторизации родителя (PR-03).
// Настоящий PostgreSQL (embedded-postgres); негативные сценарии обязательны (MASTER §3.4).
// Запуск: npm run test:db
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { applyMigrations } from '../../server/db/migrate';

const PORT = 55434;
let epg: EmbeddedPostgres;
let dataDir: string;
let db: pg.Client;

// Роуты импортируем после выставления DATABASE_URL (pool ленивый — ок, но env нужен к вызовам)
let register: typeof import('../../app/api/v1/auth/register/route').POST;
let login: typeof import('../../app/api/v1/auth/login/route').POST;
let logout: typeof import('../../app/api/v1/auth/logout/route').POST;
let verifyEmail: typeof import('../../app/api/v1/auth/verify-email/route').POST;
let sessionsList: typeof import('../../app/api/v1/auth/sessions/route').GET;
let sessionDelete: typeof import('../../app/api/v1/auth/sessions/[id]/route').DELETE;
let forgot: typeof import('../../app/api/v1/auth/password/forgot/route').POST;
let reset: typeof import('../../app/api/v1/auth/password/reset/route').POST;
let change: typeof import('../../app/api/v1/auth/password/change/route').POST;
let accountDelete: typeof import('../../app/api/v1/auth/account/route').DELETE;
let mailer: import('../../server/auth/mailer').TestMailer;

const BASE = 'http://test.local';

function cookiesOf(res: Response): string {
  const raw = (res.headers as Headers).getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

function post(handler: (r: Request) => Promise<Response>, pathName: string, body: unknown, opts: { cookie?: string; csrf?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.csrf) headers['x-csrf-token'] = opts.csrf;
  headers['x-forwarded-for'] = opts.ip ?? '203.0.113.7';
  return handler(new Request(BASE + pathName, { method: 'POST', headers, body: JSON.stringify(body) }));
}

before(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'lullaby-auth-test-'));
  epg = new EmbeddedPostgres({
    databaseDir: dataDir, port: PORT, user: 'postgres', password: 'lullaby-test',
    persistent: false, initdbFlags: ['--locale=C'],
  });
  await epg.initialise();
  await epg.start();
  await epg.createDatabase('lullaby_auth_test');
  db = new pg.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', password: 'lullaby-test', database: 'lullaby_auth_test' });
  await db.connect();
  await applyMigrations(db);
  process.env.DATABASE_URL = `postgres://postgres:lullaby-test@127.0.0.1:${PORT}/lullaby_auth_test`;
  const m = await import('../../server/auth/mailer');
  mailer = new m.TestMailer();
  m.setMailer(mailer);
  register = (await import('../../app/api/v1/auth/register/route')).POST;
  login = (await import('../../app/api/v1/auth/login/route')).POST;
  logout = (await import('../../app/api/v1/auth/logout/route')).POST;
  verifyEmail = (await import('../../app/api/v1/auth/verify-email/route')).POST;
  sessionsList = (await import('../../app/api/v1/auth/sessions/route')).GET;
  sessionDelete = (await import('../../app/api/v1/auth/sessions/[id]/route')).DELETE;
  forgot = (await import('../../app/api/v1/auth/password/forgot/route')).POST;
  reset = (await import('../../app/api/v1/auth/password/reset/route')).POST;
  change = (await import('../../app/api/v1/auth/password/change/route')).POST;
  accountDelete = (await import('../../app/api/v1/auth/account/route')).DELETE;
}, { timeout: 120_000 });

after(async () => {
  const { closeDb } = await import('../../server/db/pool');
  await closeDb();
  await db?.end();
  await epg?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

function tokenFromLastMail(): string {
  const msg = mailer.sent[mailer.sent.length - 1];
  const m = msg.body.match(/token=([A-Za-z0-9_-]+)/);
  assert.ok(m, `в письме нет токена: ${msg.body}`);
  return m[1];
}

async function registerUser(email: string, password = 'correct-horse-1'): Promise<string> {
  const res = await post(register, '/api/v1/auth/register', { email, password });
  assert.equal(res.status, 201);
  return cookiesOf(res);
}

test('AUTH: регистрация → 201, сессия выдана, письмо с токеном подтверждения', async () => {
  const cookie = await registerUser('anna@test.local');
  assert.ok(cookie.includes('lullaby_session='));
  assert.ok(cookie.includes('lullaby_csrf='));
  const msg = mailer.lastTo('anna@test.local');
  assert.ok(msg && msg.body.includes('verify'), 'письмо подтверждения не отправлено');
});

test('AUTH: дубликат email → 409; слабый пароль → 400', async () => {
  const dup = await post(register, '/api/v1/auth/register', { email: 'anna@test.local', password: 'correct-horse-1' });
  assert.equal(dup.status, 409);
  const weak = await post(register, '/api/v1/auth/register', { email: 'weak@test.local', password: '123' });
  assert.equal(weak.status, 400);
  const badEmail = await post(register, '/api/v1/auth/register', { email: 'not-an-email', password: 'correct-horse-1' });
  assert.equal(badEmail.status, 400);
});

test('AUTH: verify-email — одноразовый; повтор → 400', async () => {
  await registerUser('boris@test.local');
  const token = tokenFromLastMail();
  const ok = await post(verifyEmail, '/api/v1/auth/verify-email', { token });
  assert.equal(ok.status, 200);
  const again = await post(verifyEmail, '/api/v1/auth/verify-email', { token });
  assert.equal(again.status, 400, 'токен должен быть одноразовым');
});

test('AUTH: login — верный пароль → 200+cookie; неверный → 401; перебор → 429', async () => {
  await registerUser('clara@test.local');
  const good = await post(login, '/api/v1/auth/login', { email: 'clara@test.local', password: 'correct-horse-1' });
  assert.equal(good.status, 200);
  assert.ok(cookiesOf(good).includes('lullaby_session='));
  const bad = await post(login, '/api/v1/auth/login', { email: 'clara@test.local', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  // перебор: 5 попыток с одного IP → 429
  let locked = false;
  for (let i = 0; i < 6; i++) {
    const r = await post(login, '/api/v1/auth/login', { email: 'clara@test.local', password: 'nope-nope-1' }, { ip: '203.0.113.99' });
    if (r.status === 429) { locked = true; break; }
  }
  assert.ok(locked, 'после 5 попыток вход должен блокироваться (429)');
});

test('AUTH: несуществующий email → 401 без раскрытия информации', async () => {
  const r = await post(login, '/api/v1/auth/login', { email: 'ghost@test.local', password: 'whatever-123' });
  assert.equal(r.status, 401);
  const body = await r.json();
  assert.equal(body.error.code, 'auth');
});

test('AUTH: сессии — список только своих; без cookie → 401', async () => {
  const cookie = await registerUser('dina@test.local');
  const r = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie } }));
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.ok(Array.isArray(body.sessions) && body.sessions.length >= 1);
  assert.ok(body.sessions.some((s: { current: boolean }) => s.current));
  const anon = await sessionsList(new Request(BASE + '/api/v1/auth/sessions'));
  assert.equal(anon.status, 401);
});

test('AUTH: logout требует CSRF; после logout сессия мертва', async () => {
  const cookie = await registerUser('eva@test.local');
  const csrf = cookie.split('lullaby_csrf=')[1];
  const noCsrf = await post(logout, '/api/v1/auth/logout', {}, { cookie });
  assert.equal(noCsrf.status, 403, 'без CSRF-заголовка — 403');
  const ok = await post(logout, '/api/v1/auth/logout', {}, { cookie, csrf });
  assert.equal(ok.status, 200);
  const after = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie } }));
  assert.equal(after.status, 401, 'сессия после logout должна быть отозвана');
});

test('AUTH (изоляция): нельзя отозвать чужую сессию по id', async () => {
  const cookieA = await registerUser('family-a@test.local');
  const cookieB = await registerUser('family-b@test.local');
  const csrfA = cookieA.split('lullaby_csrf=')[1];
  const listB = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie: cookieB } }));
  const sessionsB = (await listB.json()).sessions as Array<{ id: string }>;
  // пользователь A пытается удалить сессию B
  const r = await sessionDelete(
    new Request(BASE + `/api/v1/auth/sessions/${sessionsB[0].id}`, {
      method: 'DELETE',
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
    }),
    { params: Promise.resolve({ id: sessionsB[0].id }) },
  );
  assert.equal(r.status, 404, 'чужая сессия не должна быть доступна (404 без раскрытия)');
  // а своя — удаляется
  const listA = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie: cookieA } }));
  const sessionsA = (await listA.json()).sessions as Array<{ id: string }>;
  const ok = await sessionDelete(
    new Request(BASE + `/api/v1/auth/sessions/${sessionsA[0].id}`, {
      method: 'DELETE',
      headers: { cookie: cookieA, 'x-csrf-token': csrfA },
    }),
    { params: Promise.resolve({ id: sessionsA[0].id }) },
  );
  assert.equal(ok.status, 200);
});

test('AUTH: forgot-password не раскрывает существование email; сброс отзывает сессии', async () => {
  await registerUser('gala@test.local');
  const beforeCount = mailer.sent.length;
  const ghost = await post(forgot, '/api/v1/auth/password/forgot', { email: 'nobody@test.local' });
  assert.equal(ghost.status, 200);
  assert.equal(mailer.sent.length, beforeCount, 'для несуществующего email письмо НЕ отправляется');
  const real = await post(forgot, '/api/v1/auth/password/forgot', { email: 'gala@test.local' });
  assert.equal(real.status, 200);
  assert.equal(mailer.sent.length, beforeCount + 1);
  const token = tokenFromLastMail();
  // сессия до сброса
  const cookie = await post(login, '/api/v1/auth/login', { email: 'gala@test.local', password: 'correct-horse-1' }).then(cookiesOf);
  const r1 = await post(reset, '/api/v1/auth/password/reset', { token, password: 'new-password-1' });
  assert.equal(r1.status, 200);
  // повторное использование токена — 400
  const r2 = await post(reset, '/api/v1/auth/password/reset', { token, password: 'another-pass-1' });
  assert.equal(r2.status, 400);
  // старый пароль больше не работает
  const oldLogin = await post(login, '/api/v1/auth/login', { email: 'gala@test.local', password: 'correct-horse-1' });
  assert.equal(oldLogin.status, 401);
  // сессии отозваны
  const dead = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie } }));
  assert.equal(dead.status, 401, 'после сброса пароля сессии должны отзываться');
});

test('AUTH: change-password — неверный старый → 400; смена отзывает остальные сессии', async () => {
  const cookie1 = await registerUser('hana@test.local');
  const cookie2 = await post(login, '/api/v1/auth/login', { email: 'hana@test.local', password: 'correct-horse-1' }).then(cookiesOf);
  const csrf1 = cookie1.split('lullaby_csrf=')[1];
  const bad = await post(change, '/api/v1/auth/password/change', { old: 'bad-old-pass', new: 'brand-new-pass-1' }, { cookie: cookie1, csrf: csrf1 });
  assert.equal(bad.status, 400);
  const ok = await post(change, '/api/v1/auth/password/change', { old: 'correct-horse-1', new: 'brand-new-pass-1' }, { cookie: cookie1, csrf: csrf1 });
  assert.equal(ok.status, 200);
  // текущая сессия жива, вторая — отозвана
  const s1 = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie: cookie1 } }));
  assert.equal(s1.status, 200);
  const s2 = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie: cookie2 } }));
  assert.equal(s2.status, 401, 'вторая сессия должна быть отозвана после смены пароля');
});

test('AUTH: удаление аккаунта — пометка deletion_requested_at, сессии мертвы, вход закрыт', async () => {
  const cookie = await registerUser('ida@test.local');
  const csrf = cookie.split('lullaby_csrf=')[1];
  const r = await accountDelete(
    new Request(BASE + '/api/v1/auth/account', { method: 'DELETE', headers: { cookie, 'x-csrf-token': csrf } }),
  );
  assert.equal(r.status, 200);
  const after = await sessionsList(new Request(BASE + '/api/v1/auth/sessions', { headers: { cookie } }));
  assert.equal(after.status, 401);
  const relogin = await post(login, '/api/v1/auth/login', { email: 'ida@test.local', password: 'correct-horse-1' });
  assert.equal(relogin.status, 401, 'вход после запроса удаления должен быть закрыт');
  const { rows } = await db.query(`SELECT deletion_requested_at FROM parent_accounts WHERE email = 'ida@test.local'`);
  assert.ok(rows[0].deletion_requested_at, 'deletion_requested_at должен быть установлен');
});
