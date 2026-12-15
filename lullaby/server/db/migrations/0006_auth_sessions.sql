-- 0006_auth_sessions.sql — сессии, одноразовые токены, троттлинг входа (PR-03, MASTER §3.1).
-- Down: 0006_auth_sessions.down.sql
-- Сессии хранятся на сервере (security-model.md §2): cookie несёт только токен,
-- в БД — sha256(token). Токены email-подтверждения/сброса пароля — одноразовые с TTL.

CREATE TABLE IF NOT EXISTS auth_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,          -- sha256 токена из cookie
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,          -- скользящее продление при активности
  revoked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_parent ON auth_sessions(parent_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE CASCADE,
  kind        text NOT NULL,                 -- verify_email | reset_password
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_parent ON auth_tokens(parent_id);

-- Троттлинг входа: 5 попыток / 15 минут на (email, ip) — защита от перебора
CREATE TABLE IF NOT EXISTS auth_login_attempts (
  email      citext NOT NULL,
  ip         text NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON auth_login_attempts(email, ip, attempted_at DESC);
