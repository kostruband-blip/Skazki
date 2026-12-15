// server/auth/sessions.ts — серверные сессии (PR-03, security-model.md §2).
// Cookie несёт случайный токен; в БД хранится только sha256(token).
// Ротация идентификатора при входе (fixation), отзыв при смене пароля/удалении.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';

export const SESSION_COOKIE = 'lullaby_session';
export const CSRF_COOKIE = 'lullaby_csrf';
export const CSRF_HEADER = 'x-csrf-token';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней, скользящее продление

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export interface SessionInfo {
  id: string;
  parentId: string;
  expiresAt: Date;
}

export async function createSession(
  db: Pool,
  parentId: string,
  userAgent?: string | null,
): Promise<{ token: string; session: SessionInfo }> {
  const token = newSessionToken();
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  const { rows } = await db.query(
    `INSERT INTO auth_sessions (parent_id, token_hash, user_agent, expires_at)
     VALUES ($1, $2, $3, $4) RETURNING id, parent_id, expires_at`,
    [parentId, hashToken(token), userAgent ?? null, expires],
  );
  return {
    token,
    session: { id: rows[0].id as string, parentId: rows[0].parent_id as string, expiresAt: rows[0].expires_at as Date },
  };
}

/** Находит активную (не просроченную, не отозванную) сессию по токену; продлевает TTL. */
export async function findSession(db: Pool, token: string): Promise<SessionInfo | null> {
  const { rows } = await db.query(
    `SELECT id, parent_id, expires_at FROM auth_sessions
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [hashToken(token)],
  );
  if (!rows.length) return null;
  // скользящее продление (не чаще раза в час — чтобы не писать на каждый запрос)
  await db.query(
    `UPDATE auth_sessions SET expires_at = GREATEST(expires_at, now() + $2::interval)
     WHERE id = $1 AND expires_at < now() + $2::interval - interval '1 hour'`,
    [rows[0].id as string, `${SESSION_TTL_MS} milliseconds`],
  );
  return { id: rows[0].id as string, parentId: rows[0].parent_id as string, expiresAt: rows[0].expires_at as Date };
}

export async function revokeSession(db: Pool, sessionId: string): Promise<void> {
  await db.query(`UPDATE auth_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [sessionId]);
}

export async function revokeAllSessions(db: Pool, parentId: string, exceptSessionId?: string): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE auth_sessions SET revoked_at = now()
     WHERE parent_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [parentId, exceptSessionId ?? null],
  );
  return rowCount ?? 0;
}

export async function listSessions(db: Pool, parentId: string): Promise<Array<{ id: string; userAgent: string | null; createdAt: Date; expiresAt: Date }>> {
  const { rows } = await db.query(
    `SELECT id, user_agent, created_at, expires_at FROM auth_sessions
     WHERE parent_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
    [parentId],
  );
  return rows.map((r) => ({
    id: r.id as string,
    userAgent: (r.user_agent as string | null) ?? null,
    createdAt: r.created_at as Date,
    expiresAt: r.expires_at as Date,
  }));
}

// --- cookie helpers (без внешних зависимостей) ---

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookieValue(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`;
}

export function clearSessionCookieValue(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function csrfCookieValue(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${CSRF_COOKIE}=${token}; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`;
}

/** Проверка CSRF: double-submit — значение cookie сверяется с заголовком (timing-safe). */
export function checkCsrf(cookies: Record<string, string>, headerValue: string | null): boolean {
  const cookie = cookies[CSRF_COOKIE];
  if (!cookie || !headerValue || cookie.length !== headerValue.length) return false;
  return timingSafeEqual(Buffer.from(cookie), Buffer.from(headerValue));
}
