-- 0010_indexes.sql — производительность (ЭТАП 12, MASTER §12).
-- Индексы под фактические горячие пути: списки семьи (favorites/playback_position),
-- фильтры журнала аудита по действию, очистка аналитики по дате.
-- Down: 0010_indexes.down.sql

CREATE INDEX IF NOT EXISTS idx_favorites_family ON favorites(family_id);
CREATE INDEX IF NOT EXISTS idx_playback_family ON playback_position(family_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_created ON analytics_events(created_at);
