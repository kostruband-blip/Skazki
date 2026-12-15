-- 0003_audio_series_favorites.sql — аудио-ассеты, серии, эпизоды, избранное.
-- Down: 0003_audio_series_favorites.down.sql

CREATE TABLE IF NOT EXISTS audio_assets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id     uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  storage_key  text NOT NULL,                  -- приватный ключ объекта
  voice        text NOT NULL,
  language     story_language NOT NULL,
  speed        numeric(3,2) NOT NULL,
  duration     integer,
  format       text NOT NULL DEFAULT 'mp3',
  file_size    bigint,
  checksum     text NOT NULL,                  -- sha256 файла
  params_hash  text NOT NULL,                  -- хеш(текст+голос+скорость+модель+версия)
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (story_id, params_hash)
);
CREATE INDEX IF NOT EXISTS idx_audio_story ON audio_assets(story_id);

CREATE TABLE IF NOT EXISTS series (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id        uuid REFERENCES families(id) ON DELETE CASCADE, -- NULL = общая библиотека
  child_profile_id uuid REFERENCES child_profiles(id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text,
  hero_id          text,
  world_id         text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (family_id IS NOT NULL OR child_profile_id IS NULL)  -- общая серия без профиля
);

CREATE TABLE IF NOT EXISTS series_episodes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id      uuid NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  story_id       uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  episode_number integer NOT NULL,
  UNIQUE (series_id, episode_number),
  UNIQUE (series_id, story_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id        uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  child_profile_id uuid NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  story_id         uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_id, child_profile_id, story_id)
);
