-- 0011_jobs.down.sql
DROP INDEX IF EXISTS idx_app_jobs_status;
DROP INDEX IF EXISTS idx_app_jobs_due;
DROP TABLE IF EXISTS app_jobs;
