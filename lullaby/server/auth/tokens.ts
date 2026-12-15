// server/auth/tokens.ts — одноразовые токены email-подтверждения/сброса пароля (PR-03).
// В БД хранится sha256(token); срок: verify_email — 24 часа, reset_password — 1 час.
import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';

export type TokenKind = 'verify_email' | 'reset_password' | 'restore_account';

const TTL: Record<TokenKind, string> = {
  verify_email: '24 hours',
  reset_password: '1 hour',
  restore_account: '30 days', // квота отмены удаления (data-retention §2.3)
};

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createAuthToken(db: Pool, parentId: string, kind: TokenKind): Promise<string> {
  // инвалидируем предыдущие неиспользованные токены этого типа
  await db.query(
    `UPDATE auth_tokens SET used_at = now() WHERE parent_id = $1 AND kind = $2 AND used_at IS NULL`,
    [parentId, kind],
  );
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO auth_tokens (parent_id, kind, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + $4::interval)`,
    [parentId, kind, hashToken(token), TTL[kind]],
  );
  return token;
}

/** Одноразовое потребление: возвращает parent_id или null (нет/просрочен/уже использован). */
export async function consumeAuthToken(db: Pool, token: string, kind: TokenKind): Promise<string | null> {
  const { rows } = await db.query(
    `UPDATE auth_tokens SET used_at = now()
     WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING parent_id`,
    [hashToken(token), kind],
  );
  return rows.length ? (rows[0].parent_id as string) : null;
}
