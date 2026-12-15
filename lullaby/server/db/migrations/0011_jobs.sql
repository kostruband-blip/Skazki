-- 0011_jobs.sql — очередь длительных задач (ЭТАП 12, MASTER §12).
-- Модель: таблица задач в той же БД (без микросервисов — требование MASTER §12).
-- Идемпотентность: dedupe_key UNIQUE — повторная постановка той же задачи (например,
-- «ежедневная очистка») не создаёт дубликатов при любом числе запусков планировщика.
-- Контроль параллельности: FOR UPDATE SKIP LOCKED + locked_until — несколько воркеров
-- не берут одну задачу; «зависшая» задача освобождается по истечении блокировки.
-- Приватность: payload — только операционные параметры (без детских и персональных данных).
-- Down: 0011_jobs.down.sql

CREATE TABLE IF NOT EXISTS app_jobs (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL,                          -- account_purge | analytics_retention | ...
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'queued'          -- queued | running | done | failed
               CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts     int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_at       timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  dedupe_key   text UNIQUE,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);

CREATE INDEX IF NOT EXISTS idx_app_jobs_due ON app_jobs(run_at) WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_app_jobs_status ON app_jobs(status);
