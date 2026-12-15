-- 0001_types_and_accounts.sql — справочные типы, аккаунты родителей, семьи (database-schema.md §1–2).
-- Идемпотентна: повторное применение безопасно.
-- Down: server/db/migrations/0001_types_and_accounts.down.sql

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid() на PG<13; на 13+ встроено

DO $$ BEGIN
  CREATE TYPE age_group AS ENUM ('2-3','4-5','6-8');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE story_language AS ENUM ('ru','uk','en');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE generation_status AS ENUM ('pending','running','ready','failed','blocked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE subscription_status AS ENUM ('trialing','active','past_due','canceled','expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE consent_kind AS ENUM ('analytics','data_processing','marketing');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS parent_accounts (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                  citext NOT NULL,
  authentication_provider text NOT NULL DEFAULT 'password',  -- password | oauth:<name>
  password_hash          text,                               -- NULL для oauth
  email_verified_at      timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deletion_requested_at  timestamptz,
  UNIQUE (email)
);

-- families: subscription_id FK добавляется в 0004 (таблица subscriptions создаётся там)
CREATE TABLE IF NOT EXISTS families (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id    uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE RESTRICT,
  subscription_id  uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS family_members (
  family_id  uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  parent_id  uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'owner',   -- owner | parent
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, parent_id)
);
