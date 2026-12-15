-- Down для 0005_consent_audit.sql (партиции удаляются с родительской таблицей)
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS consent_records;
