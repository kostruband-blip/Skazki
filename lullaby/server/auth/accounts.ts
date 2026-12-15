// server/auth/accounts.ts — серверная логика аккаунтов родителей (PR-03, MASTER §3.1).
// Детских аккаунтов НЕТ: детские профили принадлежат семье (PR-04).
import type { Pool } from 'pg';
import { hashPassword, verifyPassword, validatePasswordStrength } from './password';
import { createAuthToken, consumeAuthToken } from './tokens';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW = '15 minutes';

export function validateEmail(email: unknown): string | null {
  if (typeof email !== 'string' || email.length > 254 || !EMAIL_RE.test(email)) return 'Некорректный email.';
  return null;
}

export interface ParentRow {
  id: string;
  email: string;
  emailVerified: boolean;
  deletionRequested: boolean;
}

function toParent(row: Record<string, unknown>): ParentRow {
  return {
    id: String(row.id),
    email: String(row.email),
    emailVerified: row.email_verified_at !== null,
    deletionRequested: row.deletion_requested_at !== null,
  };
}

export type RegisterResult =
  | { ok: true; parentId: string; verifyToken: string }
  | { ok: false; code: 'validation' | 'conflict'; message: string };

export async function registerParent(db: Pool, email: string, password: string): Promise<RegisterResult> {
  const emailError = validateEmail(email);
  if (emailError) return { ok: false, code: 'validation', message: emailError };
  const pwError = validatePasswordStrength(password);
  if (pwError) return { ok: false, code: 'validation', message: pwError };
  const passwordHash = await hashPassword(password);
  try {
    const { rows } = await db.query(
      `INSERT INTO parent_accounts (email, password_hash) VALUES ($1, $2) RETURNING id`,
      [email, passwordHash],
    );
    const parentId = rows[0].id as string;
    const verifyToken = await createAuthToken(db, parentId, 'verify_email');
    return { ok: true, parentId, verifyToken };
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      return { ok: false, code: 'conflict', message: 'Этот email уже зарегистрирован.' };
    }
    throw e;
  }
}

export async function verifyEmail(db: Pool, token: string): Promise<string | null> {
  return consumeAuthToken(db, token, 'verify_email');
}

export type LoginResult = { ok: true; parent: ParentRow } | { ok: false; code: 'invalid' | 'locked' };

export async function loginParent(db: Pool, email: string, password: string, ip: string): Promise<LoginResult> {
  // Троттлинг перебора: до 5 попыток на (email, ip) за 15 минут
  const attempts = await db.query(
    `SELECT count(*)::int AS n FROM auth_login_attempts
     WHERE email = $1 AND ip = $2 AND attempted_at > now() - $3::interval`,
    [email, ip, LOGIN_WINDOW],
  );
  if (attempts.rows[0].n >= LOGIN_MAX_ATTEMPTS) return { ok: false, code: 'locked' };
  await db.query(`INSERT INTO auth_login_attempts (email, ip) VALUES ($1, $2)`, [email, ip]);

  const { rows } = await db.query(
    `SELECT id, email, password_hash, email_verified_at, deletion_requested_at
     FROM parent_accounts WHERE email = $1 AND deletion_requested_at IS NULL`,
    [email],
  );
  if (!rows.length) return { ok: false, code: 'invalid' };
  const valid = await verifyPassword(password, String(rows[0].password_hash ?? ''));
  if (!valid) return { ok: false, code: 'invalid' };
  // успешный вход сбрасывает счётчик попыток
  await db.query(`DELETE FROM auth_login_attempts WHERE email = $1 AND ip = $2`, [email, ip]);
  return { ok: true, parent: toParent(rows[0]) };
}

export async function changePassword(db: Pool, parentId: string, oldPassword: string, newPassword: string): Promise<'ok' | 'invalid_old' | 'validation'> {
  const pwError = validatePasswordStrength(newPassword);
  if (pwError) return 'validation';
  const { rows } = await db.query(`SELECT password_hash FROM parent_accounts WHERE id = $1`, [parentId]);
  if (!rows.length || !(await verifyPassword(oldPassword, String(rows[0].password_hash ?? '')))) return 'invalid_old';
  await db.query(`UPDATE parent_accounts SET password_hash = $1, updated_at = now() WHERE id = $2`, [
    await hashPassword(newPassword),
    parentId,
  ]);
  return 'ok';
}

/** Запрос сброса пароля: НЕ раскрывает существование аккаунта; возвращает токен только если email есть. */
export async function requestPasswordReset(db: Pool, email: string): Promise<string | null> {
  const { rows } = await db.query(
    `SELECT id FROM parent_accounts WHERE email = $1 AND deletion_requested_at IS NULL`,
    [email],
  );
  if (!rows.length) return null;
  return createAuthToken(db, rows[0].id as string, 'reset_password');
}

export async function resetPassword(db: Pool, token: string, newPassword: string): Promise<{ ok: true; parentId: string } | 'invalid_token' | 'validation'> {
  const pwError = validatePasswordStrength(newPassword);
  if (pwError) return 'validation';
  const parentId = await consumeAuthToken(db, token, 'reset_password');
  if (!parentId) return 'invalid_token';
  await db.query(`UPDATE parent_accounts SET password_hash = $1, updated_at = now() WHERE id = $2`, [
    await hashPassword(newPassword),
    parentId,
  ]);
  return { ok: true, parentId };
}

/** Запрос удаления аккаунта (отложенное: кренция 30 дней — data-retention.md §2.3). */
export async function requestAccountDeletion(db: Pool, parentId: string): Promise<void> {
  await db.query(
    `UPDATE parent_accounts SET deletion_requested_at = COALESCE(deletion_requested_at, now()), updated_at = now() WHERE id = $1`,
    [parentId],
  );
}
