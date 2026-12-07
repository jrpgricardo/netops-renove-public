-- 0070 · Centro de incidentes operacional (Incremento 0059).
-- Modelo local. ticket_ref prepara ITSM; sem conector nesta fatia.

CREATE TABLE ops_incident (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  title            text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  severity         text NOT NULL CHECK (severity IN ('baixa', 'media', 'alta', 'critica')),
  state            text NOT NULL CHECK (state IN ('aberto', 'atribuido', 'encerrado')),
  device_id        uuid,
  assignee_user_id uuid REFERENCES app_user(id),
  cause_probable   text CHECK (cause_probable IS NULL OR char_length(cause_probable) <= 2000),
  action_taken     text CHECK (action_taken IS NULL OR char_length(action_taken) <= 2000),
  ticket_ref       text CHECK (ticket_ref IS NULL OR char_length(ticket_ref) <= 128),
  evidence         jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by       uuid NOT NULL REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz,

  CONSTRAINT ops_incident_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX ops_incident_por_ambiente
  ON ops_incident (environment_id, state, updated_at DESC);

CREATE TABLE ops_incident_note (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  incident_id      uuid NOT NULL REFERENCES ops_incident(id),
  author_id        uuid NOT NULL REFERENCES app_user(id),
  body             text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ops_incident_note_por_incidente
  ON ops_incident_note (incident_id, created_at);

ALTER TABLE ops_incident ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops_incident FORCE ROW LEVEL SECURITY;
ALTER TABLE ops_incident_note ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops_incident_note FORCE ROW LEVEL SECURITY;

CREATE POLICY ops_incident_scope ON ops_incident
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE POLICY ops_incident_note_scope ON ops_incident_note
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT, UPDATE ON ops_incident TO netops_app;
GRANT SELECT, INSERT ON ops_incident_note TO netops_app;
ALTER TABLE ops_incident OWNER TO netops_owner;
ALTER TABLE ops_incident_note OWNER TO netops_owner;
