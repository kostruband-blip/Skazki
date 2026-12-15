// Удаление и восстановление аккаунта (ЭТАП 11, MASTER §11, data-retention §2.3).
// Модель: запрос удаления → квота отмены (30 дней, ПРЕДЛОЖЕНИЕ — утверждает владелец)
// → hard-delete. Отмена — по защищённой ссылке из письма (сессии уже отозваны).
// Исключение из удаления: платёжные записи (subscriptions, usage_ledger) —
// обезличиваются (family_id → NULL, миграция 0009); audit_logs сохраняются (SET NULL).
import type { Pool } from 'pg';
import { createAuthToken, consumeAuthToken } from '../auth/tokens';

export const DELETION_GRACE_DAYS = 30; // ПРЕДЛОЖЕНИЕ (data-retention §2.3) — финал за владельцем/юристом

/** Полное удаление аккаунта и данных семьи. Платёжные записи обезличиваются. */
export async function purgeAccount(db: Pool, parentId: string): Promise<boolean> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query(`SELECT email FROM parent_accounts WHERE id = $1`, [parentId]);
    if (!acc.rows.length) {
      await client.query('ROLLBACK');
      return false;
    }
    const email = String(acc.rows[0].email);
    // След в журнале аудита ДО удаления (семейная ссылка обнулится через SET NULL).
    await client.query(
      `INSERT INTO audit_logs (family_id, action, resource_type, resource_id)
       SELECT f.id, 'account.deleted', 'parent_account', $2
       FROM families f WHERE f.owner_user_id = $1`,
      [parentId, parentId],
    );
    // Семья → каскад: профили, сказки, аудио, избранное, позиции, согласия, сессии-привязки.
    await client.query(`DELETE FROM families WHERE owner_user_id = $1`, [parentId]);
    // Троттлинг входа — по email (PII → удаляется).
    await client.query(`DELETE FROM auth_login_attempts WHERE email = $1`, [email]);
    // Сессии/токены — ON DELETE CASCADE от parent_accounts.
    const del = await client.query(`DELETE FROM parent_accounts WHERE id = $1`, [parentId]);
    await client.query('COMMIT');
    return (del.rowCount ?? 0) > 0;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/** Отмена удаления по токену из письма (в течение квоты). */
export async function restoreAccount(db: Pool, token: string): Promise<boolean> {
  const parentId = await consumeAuthToken(db, token, 'restore_account');
  if (!parentId) return false;
  const r = await db.query(
    `UPDATE parent_accounts SET deletion_requested_at = NULL, updated_at = now()
     WHERE id = $1 AND deletion_requested_at IS NOT NULL`,
    [parentId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Письмо со ссылкой отмены удаления. Возвращает токен (для тестов/логов — не для клиента). */
export async function createRestoreToken(db: Pool, parentId: string): Promise<string> {
  return createAuthToken(db, parentId, 'restore_account');
}

/** Очистка аккаунтов с истёкшей квотой отмены. Возвращает число удалённых. */
export async function purgeDueAccounts(
  db: Pool,
  now = new Date(),
  graceDays = DELETION_GRACE_DAYS,
): Promise<number> {
  const cutoff = new Date(now.getTime() - graceDays * 24 * 3600 * 1000);
  const { rows } = await db.query(
    `SELECT id FROM parent_accounts
     WHERE deletion_requested_at IS NOT NULL AND deletion_requested_at <= $1`,
    [cutoff],
  );
  let purged = 0;
  for (const r of rows) {
    if (await purgeAccount(db, String(r.id))) purged++;
  }
  return purged;
}
