-- 0002_profiles_and_stories.sql — детские профили, сказки, позиции прослушивания.
-- Down: 0002_profiles_and_stories.down.sql

CREATE TABLE IF NOT EXISTS child_profiles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id          uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  display_name       varchar(40),                 -- NULL допустим (псевдоним/без имени)
  age_group          age_group NOT NULL,
  preferred_language story_language NOT NULL DEFAULT 'ru',
  preferred_voice    text,
  preferred_hero     text,
  preferred_world    text,
  adventure_progress jsonb NOT NULL DEFAULT '{}', -- прогресс карты приключений
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_child_profiles_family ON child_profiles(family_id);

CREATE TABLE IF NOT EXISTS stories (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        text,                          -- локальный id (crypto.randomUUID) для sync
  family_id        uuid REFERENCES families(id) ON DELETE CASCADE, -- NULL только для is_library
  child_profile_id uuid REFERENCES child_profiles(id) ON DELETE SET NULL,
  title            varchar(160) NOT NULL,
  text             text NOT NULL,
  language         story_language NOT NULL,
  age_group        age_group,
  topic            text NOT NULL,
  hero             text,
  world            text,
  duration         integer,                       -- секунды аудио (NULL до озвучки)
  continuation_of  uuid REFERENCES stories(id) ON DELETE SET NULL,
  generation_status generation_status NOT NULL DEFAULT 'ready',
  is_library       boolean NOT NULL DEFAULT false, -- общая библиотека (family_id IS NULL)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_id, client_id),
  CHECK (family_id IS NOT NULL OR is_library)    -- библиотечная сказка только с is_library
);
CREATE INDEX IF NOT EXISTS idx_stories_family_created ON stories(family_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_child ON stories(child_profile_id);

CREATE TABLE IF NOT EXISTS playback_position (
  story_id     uuid PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
  family_id    uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  position_sec integer NOT NULL DEFAULT 0,
  finished     boolean NOT NULL DEFAULT false,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
