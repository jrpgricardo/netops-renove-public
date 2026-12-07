-- 0072 · Workspace Batfish offline (Incremento 0061).
-- Metadados e validações com outcome honesto; sem config bruta.

CREATE TABLE batfish_workspace (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  label            text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  site             text CHECK (site IS NULL OR char_length(site) BETWEEN 1 AND 120),
  block_on_critical boolean NOT NULL DEFAULT false,
  created_by       uuid NOT NULL REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX batfish_workspace_por_ambiente
  ON batfish_workspace (environment_id, updated_at DESC);

CREATE TABLE batfish_snapshot (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  workspace_id     uuid NOT NULL REFERENCES batfish_workspace(id),
  label            text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  device_ids       jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_note      text CHECK (source_note IS NULL OR char_length(source_note) <= 500),
  created_by       uuid NOT NULL REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX batfish_snapshot_por_workspace
  ON batfish_snapshot (workspace_id, created_at DESC);

CREATE TABLE batfish_validation (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  workspace_id     uuid NOT NULL REFERENCES batfish_workspace(id),
  snapshot_id      uuid NOT NULL REFERENCES batfish_snapshot(id),
  case_kind        text NOT NULL CHECK (case_kind IN ('reachability', 'rota', 'interface_critica')),
  outcome          text NOT NULL CHECK (outcome IN ('motor_ausente', 'limitacao', 'falha', 'sucesso')),
  limitations      text NOT NULL CHECK (char_length(limitations) BETWEEN 1 AND 2000),
  summary          text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 500),
  created_by       uuid NOT NULL REFERENCES app_user(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX batfish_validation_por_workspace
  ON batfish_validation (workspace_id, created_at DESC);

ALTER TABLE batfish_workspace ENABLE ROW LEVEL SECURITY;
ALTER TABLE batfish_workspace FORCE ROW LEVEL SECURITY;
ALTER TABLE batfish_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE batfish_snapshot FORCE ROW LEVEL SECURITY;
ALTER TABLE batfish_validation ENABLE ROW LEVEL SECURITY;
ALTER TABLE batfish_validation FORCE ROW LEVEL SECURITY;

CREATE POLICY batfish_workspace_scope ON batfish_workspace
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE POLICY batfish_snapshot_scope ON batfish_snapshot
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE POLICY batfish_validation_scope ON batfish_validation
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT, UPDATE ON batfish_workspace TO netops_app;
GRANT SELECT, INSERT ON batfish_snapshot TO netops_app;
GRANT SELECT, INSERT ON batfish_validation TO netops_app;
ALTER TABLE batfish_workspace OWNER TO netops_owner;
ALTER TABLE batfish_snapshot OWNER TO netops_owner;
ALTER TABLE batfish_validation OWNER TO netops_owner;
