-- 0069 · Coleta NAPALM get_bgp_neighbors (Incremento 0052). Não é LLDP.

CREATE TABLE device_napalm_neighbors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  device_id        uuid NOT NULL,
  outcome          text NOT NULL CHECK (outcome IN ('sucesso', 'falha', 'capacidade_nao_suportada')),
  driver           text,
  source           text NOT NULL CHECK (source = 'get_bgp_neighbors'),
  neighbors        jsonb NOT NULL DEFAULT '[]'::jsonb,
  sanitized_error  text,
  correlation_id   text NOT NULL,
  collected_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_napalm_neighbors_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX device_napalm_neighbors_por_dispositivo
  ON device_napalm_neighbors (device_id, collected_at DESC);

ALTER TABLE device_napalm_neighbors ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_napalm_neighbors FORCE ROW LEVEL SECURITY;

CREATE POLICY device_napalm_neighbors_scope ON device_napalm_neighbors
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

GRANT SELECT, INSERT ON device_napalm_neighbors TO netops_app;
ALTER TABLE device_napalm_neighbors OWNER TO netops_owner;
