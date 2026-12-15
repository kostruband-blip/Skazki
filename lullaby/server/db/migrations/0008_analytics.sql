-- 0008_analytics.sql — продуктовая аналитика (ЭТАП 9, MASTER §9).
-- Приватность (MASTER §11): НЕТ идентификаторов — ни семьи, ни аккаунта, ни ребёнка;
-- НЕТ свободного текста — только коды каталога (событие/язык/тема).
-- Минимизация данных: всё остальное считается агрегатами из существующих таблиц.
-- Хранение: 13 месяцев (см. data-retention.md). Down: 0008_analytics.down.sql

CREATE TABLE IF NOT EXISTS analytics_events (
  id         bigserial PRIMARY KEY,
  event      text NOT NULL,
  lang       text NULL,       -- ru | uk | en (код каталога)
  topic      text NULL,       -- код каталога тем
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_event_created ON analytics_events(event, created_at DESC);
