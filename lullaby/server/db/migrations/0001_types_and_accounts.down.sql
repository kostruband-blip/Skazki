-- Down для 0001_types_and_accounts.sql (обратный порядок).
DROP TABLE IF EXISTS family_members;
DROP TABLE IF EXISTS families;
DROP TABLE IF EXISTS parent_accounts;
DROP TYPE IF EXISTS consent_kind;
DROP TYPE IF EXISTS subscription_status;
DROP TYPE IF EXISTS generation_status;
DROP TYPE IF EXISTS story_language;
DROP TYPE IF EXISTS age_group;
DROP EXTENSION IF EXISTS pgcrypto;
DROP EXTENSION IF EXISTS citext;
