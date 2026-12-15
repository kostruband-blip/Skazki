-- 0009_privacy.down.sql — вернуть CASCADE + NOT NULL.
-- ВНИМАНИЕ: падает, если остались обезличенные записи (family_id IS NULL) — удалите их вручную.
DELETE FROM subscriptions WHERE family_id IS NULL;
DELETE FROM usage_ledger WHERE family_id IS NULL;

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_family_id_fkey;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_family_id_fkey
  FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE subscriptions ALTER COLUMN family_id SET NOT NULL;

ALTER TABLE usage_ledger DROP CONSTRAINT IF EXISTS usage_ledger_family_id_fkey;
ALTER TABLE usage_ledger ADD CONSTRAINT usage_ledger_family_id_fkey
  FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE usage_ledger ALTER COLUMN family_id SET NOT NULL;
