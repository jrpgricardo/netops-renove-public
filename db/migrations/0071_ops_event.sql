-- 0071 · Evento operacional unificado (Incremento 0060).

CREATE TABLE ops_event (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  kind             text NOT NULL CHECK (kind IN ('manual', 'falha_coleta', 'analise', 'mudanca')),
  device_id        uuid,
  site             text CHECK (site IS NULL OR char_length(site) <= 128),
  severity         text NOT NULL CHECK (severity IN ('info', 'aviso', 'alta')),
  summary          text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 500),
  source           text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 64),
  source_ref       text CHECK (source_ref IS NULL OR char_length(source_ref) <= 128),
  incident_id      uuid REFERENCES ops_incident(id),
  occurred_at      timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NOT NULL REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ops_event_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX ops_event_por_dispositivo
  ON ops_event (device_id, occurred_at DESC);

CREATE INDEX ops_event_por_incidente
  ON ops_event (incident_id) WHERE incident_id IS NOT NULL;

ALTER TABLE ops_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops_event FORCE ROW LEVEL SECURITY;

CREATE POLICY ops_event_scope ON ops_event
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT, UPDATE ON ops_event TO netops_app;
ALTER TABLE ops_event OWNER TO netops_owner;
