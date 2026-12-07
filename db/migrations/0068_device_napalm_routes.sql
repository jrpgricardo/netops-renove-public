-- 0068 · Coleta NAPALM get_route_to (Incremento 0052).

CREATE TABLE device_napalm_routes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  device_id        uuid NOT NULL,
  outcome          text NOT NULL CHECK (outcome IN ('sucesso', 'falha', 'capacidade_nao_suportada')),
  driver           text,
  source           text NOT NULL CHECK (source = 'get_route_to'),
  routes           jsonb NOT NULL DEFAULT '[]'::jsonb,
  sanitized_error  text,
  correlation_id   text NOT NULL,
  collected_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_napalm_routes_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX device_napalm_routes_por_dispositivo
  ON device_napalm_routes (device_id, collected_at DESC);

ALTER TABLE device_napalm_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_napalm_routes FORCE ROW LEVEL SECURITY;

CREATE POLICY device_napalm_routes_scope ON device_napalm_routes
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT ON device_napalm_routes TO netops_app;
ALTER TABLE device_napalm_routes OWNER TO netops_owner;
