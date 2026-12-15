# database-schema.md — Схема PostgreSQL (Этап 2)

Статус: **ПРЕДЛОЖЕНИЕ НА СОГЛАСОВАНИЕ** (выбор провайдера/ORM — за владельцем).
Dialect: PostgreSQL 15+. Миграции: нумерованные SQL-файлы (`server/db/migrations/
NNNN_name.sql`) + таблица `schema_migrations`; ORM не требуется (см. `architecture.md` §2).

## 0. Сверка с существующими сущностями (без дубликатов)

Существующие локальные модели → целевые таблицы → миграция данных:

| Локально сейчас | Файл | Целевая таблица | Миграция |
|---|---|---|---|
| `Story` (localStorage `lullaby.stories.v1`) | `lib/types.ts` | `stories` (+`child_profile_id`) | `sync/import`: по клиентскому `client_id` (id сказки), дедупликация UNIQUE |
| `Profile` (имя/возраст/герой/друг) | `lib/types.ts` | `child_profiles` (display_name ОПЦИОНАЛЬНО) | импорт профиля; `preferred_hero/world` из полей |
| `favorites` (`lullaby.favorites.v1`) | `lib/storage.ts` | `favorites` | импорт списком, UNIQUE(family,child,story) |
| позиция прослушивания (`lullaby.progress.v1`) | `lib/storage.ts` | `playback_position` | импорт; таблица добавлена к §2.2 (позиция входит в синхронизацию MASTER §4.1) |
| `recent` (`lullaby.recent.v1`) | `lib/storage.ts` | не переносится (мобильная логика UI) | остаётся локальным |
| серии библиотеки (`library.ts`, `library-more.json`) | `lib/library*.ts/json` | `series`/`series_episodes` с `family_id IS NULL` = общие | генерационная миграция; пользовательские серии — новые строки |
| согласие (`lullaby.consent.v1`) | `lib/consent.ts` | `consent_records` | импорт при регистрации (сверка версии политики) |
| бюджеты (`lib/budget.ts`, Redis-счётчики) | `lib/budget.ts` | `usage_ledger` (+существующий Redis) | Redis остаётся оперативным слоем; ledger — история |
| приключения (прогресс миров, localStorage) | `lib/storage.ts` | `child_profiles.adventure_progress jsonb` | поле профиля |

Дубликатов не создаётся: существующие `lib/*`-модели продолжают работать в локальном
режиме; серверные таблицы — их надмножество для семейного режима.

## 1. Справочные типы

```sql
CREATE TYPE age_group AS ENUM ('2-3','4-5','6-8');
CREATE TYPE story_language AS ENUM ('ru','uk','en');
CREATE TYPE generation_status AS ENUM ('pending','running','ready','failed','blocked');
CREATE TYPE subscription_status AS ENUM ('trialing','active','past_due','canceled','expired');
CREATE TYPE consent_kind AS ENUM ('analytics','data_processing','marketing');
```

## 2. Сущности (MASTER §2.2) — DDL

### ParentAccount
```sql
CREATE TABLE parent_accounts (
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
```

### Family
```sql
CREATE TABLE families (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id    uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE RESTRICT,
  subscription_id  uuid,            -- FK добавляется после создания subscriptions (ниже)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE families
  ADD CONSTRAINT fk_families_subscription
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL;
-- членство семьи (второй родитель — по решению владельца; MVP: владелец = единственный участник)
CREATE TABLE family_members (
  family_id  uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  parent_id  uuid NOT NULL REFERENCES parent_accounts(id) ON DELETE CASCADE,
  role       text NOT NULL DEFAULT 'owner',   -- owner | parent
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (family_id, parent_id)
);
```

### ChildProfile (имя необязательно, псевдонимы)
```sql
CREATE TABLE child_profiles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id          uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  display_name       varchar(40),                 -- NULL допустим (псевдоним/без имени)
  age_group          age_group NOT NULL,
  preferred_language story_language NOT NULL DEFAULT 'ru',
  preferred_voice    text,
  preferred_hero     text,
  preferred_world    text,
  adventure_progress jsonb NOT NULL DEFAULT '{}', -- прогресс карты приключений (локальный аналог)
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_child_profiles_family ON child_profiles(family_id);
```

### Story (+ client_id для миграции/идемпотентности синхронизации)
```sql
CREATE TABLE stories (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        text,                          -- локальный id (crypto.randomUUID) для sync
  family_id        uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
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
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_id, client_id)
);
CREATE INDEX idx_stories_family_created ON stories(family_id, created_at DESC);
CREATE INDEX idx_stories_child ON stories(child_profile_id);
```

### AudioAsset (идентичность по checksum параметров озвучки)
```sql
CREATE TABLE audio_assets (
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
CREATE INDEX idx_audio_story ON audio_assets(story_id);
```

### Series / SeriesEpisode (общие серии: family_id NULL)
```sql
CREATE TABLE series (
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
CREATE TABLE series_episodes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id      uuid NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  story_id       uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  episode_number integer NOT NULL,
  UNIQUE (series_id, episode_number),
  UNIQUE (series_id, story_id)
);
```
Общая библиотека (сейчас `library.ts` / `library-more.json`): генерационная миграция
создаёт `series`/`stories` с `family_id IS NULL` и флагом `is_library` (добавить
`is_library boolean NOT NULL DEFAULT false` в `stories`) — read-only для семей.

### Favorite
```sql
CREATE TABLE favorites (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id        uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  child_profile_id uuid REFERENCES child_profiles(id) ON DELETE CASCADE,
  story_id         uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family_id, child_profile_id, story_id)
);
```

### PlaybackPosition (позиция прослушивания — часть синхронизации §4.1)
```sql
CREATE TABLE playback_position (
  story_id     uuid PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
  family_id    uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  position_sec integer NOT NULL DEFAULT 0,
  finished     boolean NOT NULL DEFAULT false,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
```

### Subscription
```sql
CREATE TABLE subscriptions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id                uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  provider                 text NOT NULL,               -- stripe | liqpay | ... (адаптер)
  provider_customer_id     text,
  provider_subscription_id text,
  plan                     text NOT NULL,               -- free | premium_monthly | premium_yearly
  status                   subscription_status NOT NULL,
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  cancel_at_period_end     boolean NOT NULL DEFAULT false,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
CREATE INDEX idx_subscriptions_family ON subscriptions(family_id);
```

### UsageLedger (журнал операций — история поверх Redis-счётчиков)
```sql
CREATE TABLE usage_ledger (
  id            bigserial PRIMARY KEY,
  family_id     uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  operation     text NOT NULL,   -- story_generate | tts_synthesize | ...
  quantity      integer NOT NULL,
  unit          text NOT NULL,   -- calls | chars | tokens | seconds
  provider_cost numeric(12,6),   -- USD; заполняется расчётом себестоимости
  request_id    text,            -- идемпотентность внешних операций
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_usage_family_created ON usage_ledger(family_id, created_at DESC);
```

### ConsentRecord
```sql
CREATE TABLE consent_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id      uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  consent_type   consent_kind NOT NULL,
  policy_version text NOT NULL,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz
);
CREATE INDEX idx_consent_family ON consent_records(family_id, consent_type);
```

### AuditLog (партиционирование по месяцам — объём растёт)
```sql
CREATE TABLE audit_logs (
  id            bigserial,
  family_id     uuid REFERENCES families(id) ON DELETE SET NULL,
  actor_id      uuid,
  action        text NOT NULL,
  resource_type text NOT NULL,
  resource_id   text,
  created_at    timestamptz NOT NULL DEFAULT now()
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_audit_family ON audit_logs(family_id, created_at DESC);
```

### WebhookEvents (idempotency платёжных событий — обязательно до обработки)
```sql
CREATE TABLE webhook_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL,
  provider_event_id text NOT NULL,
  payload           jsonb NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz,
  status            text NOT NULL DEFAULT 'received', -- received | processed | failed
  UNIQUE (provider, provider_event_id)
);
```

## 3. Индексы и целостность — итог

- все `family_id` — каскадное удаление (семья удаляется → данные семьи удаляются,
  кроме `usage_ledger`/`audit_logs`/`webhook_events`, где FK с ON DELETE SET NULL/RESTRICT
  сохраняют платёжные записи (MASTER §4.4, `data-retention.md`));
- уникальности: (family, client_id) для stories, (provider, provider_subscription_id),
  (provider, provider_event_id), (story_id, params_hash) аудио;
- `citext` для email (регистронезависимый UNIQUE).

## 4. Миграции (порядок)

1. `0001_types_and_accounts.sql` — типы, parent_accounts, families, family_members.
2. `0002_profiles_and_stories.sql` — child_profiles, stories, playback_position.
3. `0003_audio_series_favorites.sql` — audio_assets, series, series_episodes, favorites.
4. `0004_billing.sql` — subscriptions, usage_ledger, webhook_events.
5. `0005_consent_audit.sql` — consent_records, audit_logs (+партиции на 12 месяцев).
6. `0006_auth_sessions.sql` — auth_sessions, auth_tokens, auth_login_attempts (PR-03:
   серверные сессии и одноразовые токены).
7. `0007_story_soft_delete.sql` — мягкое удаление сказок (PR-05, data-retention.md §2.1).
8. `0008_analytics.sql` — analytics_events: продуктовые события без идентификаторов
   (ЭТАП 9, MASTER §9).
9. `0009_privacy.sql` — удаление аккаунта/семьи: deletion_requested_at, обезличивание
   платёжных записей (ЭТАП 11, data-retention §2.3).
10. `0010_indexes.sql` — индексы горячих путей (ЭТАП 12, performance.md §1).
11. `0011_jobs.sql` — app_jobs: очередь длительных задач (ЭТАП 12, performance.md §3;
    операционная таблица, не входит в 12 сущностей MASTER §2.2).

Каждая миграция идемпотентна (IF NOT EXISTS / DO $$); откат — down-скрипты в том же PR.
Реализация: `server/db/migrations/`, применение — `npm run db:migrate` (advisory lock,
schema_migrations), откат шага — `npm run db:rollback`.
