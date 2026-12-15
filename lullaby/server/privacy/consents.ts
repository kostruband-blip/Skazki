// Родительские согласия (ЭТАП 11, MASTER §11, api-contracts §7).
// Согласия даёт РОДИТЕЛЬ (аккаунт семьи); детских согласий в системе нет.
// Строки согласий хранятся до удаления аккаунта; ревокация ставит revoked_at.
// Версия политики фиксируется — при изменении политики требуется новое согласие.
import type { Pool } from 'pg';

export const CONSENT_TYPES = ['analytics', 'data_processing', 'marketing'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Версия политик (docs/privacy-policy.md, docs/terms-of-service.md — ЧЕРНОВИКИ для юриста). */
export const CURRENT_POLICY_VERSION = '2026-12-draft1';

export interface ConsentRow {
  consent_type: string;
  policy_version: string;
  granted_at: string;
  revoked_at: string | null;
}

export function isValidConsentType(x: string): x is ConsentType {
  return (CONSENT_TYPES as readonly string[]).includes(x);
}

export async function listConsents(db: Pool, familyId: string): Promise<ConsentRow[]> {
  const { rows } = await db.query(
    `SELECT consent_type, policy_version, granted_at, revoked_at
     FROM consent_records WHERE family_id = $1
     ORDER BY granted_at DESC`,
    [familyId],
  );
  return rows.map((r) => ({
    consent_type: String(r.consent_type),
    policy_version: String(r.policy_version),
    granted_at: new Date(r.granted_at as string).toISOString(),
    revoked_at: r.revoked_at == null ? null : new Date(r.revoked_at as string).toISOString(),
  }));
}

/** Выдача согласия: новая строка (повторная выдача после ревокации — новая запись). */
export async function grantConsent(
  db: Pool,
  familyId: string,
  type: ConsentType,
  policyVersion: string = CURRENT_POLICY_VERSION,
): Promise<ConsentRow> {
  const { rows } = await db.query(
    `INSERT INTO consent_records (family_id, consent_type, policy_version)
     VALUES ($1, $2, $3)
     RETURNING consent_type, policy_version, granted_at, revoked_at`,
    [familyId, type, policyVersion],
  );
  const r = rows[0];
  return {
    consent_type: String(r.consent_type),
    policy_version: String(r.policy_version),
    granted_at: new Date(r.granted_at as string).toISOString(),
    revoked_at: null,
  };
}

/** Отзыв: все действующие согласия этого типа помечаются revoked_at. */
export async function revokeConsent(db: Pool, familyId: string, type: ConsentType): Promise<number> {
  const r = await db.query(
    `UPDATE consent_records SET revoked_at = now()
     WHERE family_id = $1 AND consent_type = $2 AND revoked_at IS NULL`,
    [familyId, type],
  );
  return r.rowCount ?? 0;
}

/** Действует ли согласие (для серверных решений об аналитике и т.п.). */
export async function hasActiveConsent(db: Pool, familyId: string, type: ConsentType): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM consent_records
     WHERE family_id = $1 AND consent_type = $2 AND revoked_at IS NULL LIMIT 1`,
    [familyId, type],
  );
  return rows.length > 0;
}
