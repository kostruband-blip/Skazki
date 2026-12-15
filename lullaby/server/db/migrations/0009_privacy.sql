-- 0009_privacy.sql — приватность: удаление аккаунта/семьи (ЭТАП 11, data-retention §2.3).
-- Платёжные записи — ИСКЛЮЧЕНИЕ из удаления (налоговое законодательство): при удалении
-- семьи subscriptions и usage_ledger СОХРАНЯЮТСЯ обезличенно (family_id → NULL).
-- Остальные данные семьи удаляются каскадно (см. 0002–0003). Down: 0009_privacy.down.sql

ALTER TABLE subscriptions ALTER COLUMN family_id DROP NOT NULL;
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_family_id_fkey;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_family_id_fkey
  FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE SET NULL;

ALTER TABLE usage_ledger ALTER COLUMN family_id DROP NOT NULL;
ALTER TABLE usage_ledger DROP CONSTRAINT IF EXISTS usage_ledger_family_id_fkey;
ALTER TABLE usage_ledger ADD CONSTRAINT usage_ledger_family_id_fkey
  FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE SET NULL;
