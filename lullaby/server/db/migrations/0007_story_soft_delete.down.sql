-- Down для 0007_story_soft_delete.sql
DROP INDEX IF EXISTS idx_stories_deleted;
ALTER TABLE stories DROP COLUMN IF EXISTS deleted_at;
