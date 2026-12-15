-- 0004_billing.sql — подписки, журнал использования, идемпотентность webhook.
-- Down: 0004_billing.down.sql

CREATE TABLE IF NOT EXISTS subscriptions (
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
CREATE INDEX IF NOT EXISTS idx_subscriptions_family ON subscriptions(family_id);

-- FK families.subscription_id (отложена из 0001)
DO $$ BEGIN
  ALTER TABLE families
    ADD CONSTRAINT fk_families_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS usage_ledger (
  id            bigserial PRIMARY KEY,
  family_id     uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  operation     text NOT NULL,   -- story_generate | tts_synthesize | ...
  quantity      integer NOT NULL,
  unit          text NOT NULL,   -- calls | chars | tokens | seconds
  provider_cost numeric(12,6),   -- USD; заполняется расчётом себестоимости
  request_id    text,            -- идемпотентность внешних операций
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_usage_family_created ON usage_ledger(family_id, created_at DESC);

CREATE TABLE IF NOT EXISTS webhook_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          text NOT NULL,
  provider_event_id text NOT NULL,
  payload           jsonb NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz,
  status            text NOT NULL DEFAULT 'received', -- received | processed | failed
  UNIQUE (provider, provider_event_id)
);
