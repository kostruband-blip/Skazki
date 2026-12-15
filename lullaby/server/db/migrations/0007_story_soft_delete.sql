-- 0007_story_soft_delete.sql — мягкое удаление сказок (PR-05, data-retention.md §2.1).
-- Down: 0007_story_soft_delete.down.sql
-- Сказка помечается deleted_at, hard-delete — по политике (30 дней кренции);
-- аудио/избранное/связи удаляются немедленно (см. server/library/service.ts).

ALTER TABLE stories ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_stories_deleted ON stories(deleted_at) WHERE deleted_at IS NOT NULL;
