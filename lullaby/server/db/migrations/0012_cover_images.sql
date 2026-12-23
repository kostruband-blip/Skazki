-- 0012_cover_images.sql — кэш сгенерированных обложек (бесплатный генератор изображений).
-- Назначение: обложка генерируется ОДИН раз на сочетание «мир + герой + друг» и
-- переиспользуется всеми, поэтому бесплатный дневной лимит провайдера не сгорает,
-- а картинка грузится мгновенно.
-- Приватность (безопасность детей): в таблице НЕТ детских и персональных данных.
-- key = sha256 версионированного промпта, собранного ТОЛЬКО из значений каталога
-- (мир, герой, друг) — см. lib/cover-prompt.ts. Имена детей, возрасты, тексты сказок
-- и свободные темы здесь не хранятся и в генератор не отправляются.
-- Обложка — декоративная иллюстрация, она не публикуется в общей библиотеке:
-- показывается только в карточке/плеере той семьи, которая создала сказку.
-- Down: 0012_cover_images.down.sql

CREATE TABLE IF NOT EXISTS cover_images (
  key          text PRIMARY KEY,                   -- 32 hex-символа (sha256 промпта)
  content_type text NOT NULL
               CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data         bytea NOT NULL,
  size         int NOT NULL,
  hits         int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);

-- вытеснение старых обложек по давности использования (ограничение объёма)
CREATE INDEX IF NOT EXISTS idx_cover_images_last_used ON cover_images(last_used_at);
