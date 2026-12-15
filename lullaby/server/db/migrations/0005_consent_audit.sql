-- 0005_consent_audit.sql — согласия и журнал аудита (партиционирован по месяцам).
-- Down: 0005_consent_audit.down.sql
-- Примечание: audit_logs хранит платёжные/юридические следы — НЕ каскадно удаляется
-- (family_id ON DELETE SET NULL), см. data-retention.md.

CREATE TABLE IF NOT EXISTS consent_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id      uuid NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  consent_type   consent_kind NOT NULL,
  policy_version text NOT NULL,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_consent_family ON consent_records(family_id, consent_type);

CREATE TABLE IF NOT EXISTS audit_logs (
  id            bigserial,
  family_id     uuid REFERENCES families(id) ON DELETE SET NULL,
  actor_id      uuid,
  action        text NOT NULL,
  resource_type text NOT NULL,
  resource_id   text,
  created_at    timestamptz NOT NULL DEFAULT now()
) PARTITION BY RANGE (created_at);

-- Партиции на 12 месяцев вперёд от текущего месяца + default-партиция-страховка.
DO $$
DECLARE
  i integer;
  start_ts timestamptz;
  end_ts timestamptz;
  part_name text;
BEGIN
  FOR i IN 0..11 LOOP
    start_ts := date_trunc('month', now()) + (i || ' months')::interval;
    end_ts := start_ts + interval '1 month';
    part_name := 'audit_logs_y' || to_char(start_ts, 'YYYY') || 'm' || to_char(start_ts, 'MM');
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = part_name) THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF audit_logs FOR VALUES FROM (%L) TO (%L)',
                     part_name, start_ts, end_ts);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'audit_logs_default') THEN
    EXECUTE 'CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_audit_family ON audit_logs(family_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
