-- Down для 0004_billing.sql
ALTER TABLE families DROP CONSTRAINT IF EXISTS fk_families_subscription;
DROP TABLE IF EXISTS webhook_events;
DROP TABLE IF EXISTS usage_ledger;
DROP TABLE IF EXISTS subscriptions;
