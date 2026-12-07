-- 0027 · Tentativas de validação, descoberta e identidade de host pendente (Inc 2, T417+).

ALTER TABLE device
  ADD COLUMN pending_host_fingerprint text,
  ADD COLUMN pending_host_fingerprint_kind text
    CHECK (pending_host_fingerprint_kind IS NULL OR pending_host_fingerprint_kind IN ('ssh', 'tls')),
  ADD COLUMN host_identity_confirmed_at timestamptz;

COMMENT ON COLUMN device.pending_host_fingerprint IS
  'Fingerprint observado aguardando confirmação explícita — nunca TOFU automático.';
COMMENT ON COLUMN device.known_host_fingerprint IS
  'Identidade confirmada pelo administrador após primeira observação.';

CREATE TABLE validation_attempt (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  uuid NOT NULL REFERENCES organization(id),
  environment_id          uuid NOT NULL REFERENCES environment(id),
  device_id               uuid NOT NULL REFERENCES device(id),
  initiated_by            uuid NOT NULL REFERENCES app_user(id),
  started_at              timestamptz NOT NULL DEFAULT now(),
  finished_at             timestamptz,
  auth_method             text NOT NULL,
  credential_version      integer,
  resolved_addresses      inet[] NOT NULL DEFAULT '{}',
  verdict                 text NOT NULL,
  duration_ms             integer,
  sanitized_error         text,
  job_jti                 text NOT NULL,
  device_snapshot_version integer NOT NULL DEFAULT 1,
  correlation_id          text NOT NULL,
  observed_fingerprint    text,
  observed_fingerprint_kind text
    CHECK (observed_fingerprint_kind IS NULL OR observed_fingerprint_kind IN ('ssh', 'tls'))
);

ALTER TABLE validation_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE validation_attempt FORCE ROW LEVEL SECURITY;

CREATE POLICY validation_attempt_scope ON validation_attempt
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE INDEX validation_attempt_device_started ON validation_attempt (device_id, started_at DESC);

CREATE TABLE discovery_result (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  uuid NOT NULL REFERENCES organization(id),
  environment_id          uuid NOT NULL REFERENCES environment(id),
  validation_attempt_id   uuid NOT NULL REFERENCES validation_attempt(id),
  device_id               uuid NOT NULL REFERENCES device(id),
  reported_hostname       text,
  reported_vendor         text,
  reported_model          text,
  os_version              text,
  serial_number           text,
  uptime_seconds          bigint,
  interface_count         integer,
  partial                 boolean NOT NULL DEFAULT false,
  collected_at            timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE discovery_result ENABLE ROW LEVEL SECURITY;
ALTER TABLE discovery_result FORCE ROW LEVEL SECURITY;

CREATE POLICY discovery_result_scope ON discovery_result
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE INDEX discovery_result_device ON discovery_result (device_id, collected_at DESC);

CREATE TABLE discovery_raw (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id               uuid NOT NULL REFERENCES organization(id),
  environment_id       uuid NOT NULL REFERENCES environment(id),
  discovery_result_id  uuid NOT NULL REFERENCES discovery_result(id),
  content_redacted     text NOT NULL,
  retention_until      timestamptz NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE discovery_raw ENABLE ROW LEVEL SECURITY;
ALTER TABLE discovery_raw FORCE ROW LEVEL SECURITY;

CREATE POLICY discovery_raw_scope ON discovery_raw
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT, UPDATE ON validation_attempt, discovery_result, discovery_raw TO netops_app;

ALTER TABLE validation_attempt OWNER TO netops_owner;
ALTER TABLE discovery_result OWNER TO netops_owner;
ALTER TABLE discovery_raw OWNER TO netops_owner;

-- Rotina de recuperação de validações órfãs (T439) — espelha runner.ts.
INSERT INTO scheduled_job (name)
VALUES ('validation_orphan_recovery')
ON CONFLICT (name) DO NOTHING;

-- T456 · Métrica SC-002 — janela 30 dias, alerta se classificação < 95%.
INSERT INTO scheduled_job (name)
VALUES ('validation_sc002_metric')
ON CONFLICT (name) DO NOTHING;
