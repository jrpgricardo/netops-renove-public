-- 0025 · Destinos autorizados por par (Incremento 2, T416, ADR-0020).

CREATE TABLE authorized_destination (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  kind           text NOT NULL CHECK (kind IN ('host', 'prefix', 'domain')),
  value          text NOT NULL,
  priority       integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES app_user(id),
  UNIQUE (org_id, environment_id, kind, value)
);

ALTER TABLE authorized_destination ENABLE ROW LEVEL SECURITY;
ALTER TABLE authorized_destination FORCE ROW LEVEL SECURITY;

CREATE POLICY authorized_destination_scope ON authorized_destination
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

COMMENT ON TABLE authorized_destination IS
  'Allowlist por tenant — camada 2 (ADR-0020). Lista vazia = nenhum destino.';

GRANT SELECT, INSERT, UPDATE, DELETE ON authorized_destination TO netops_app;

ALTER TABLE authorized_destination OWNER TO netops_owner;
