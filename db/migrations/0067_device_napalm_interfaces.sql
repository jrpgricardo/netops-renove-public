-- 0067 · Última coleta NAPALM get_interfaces (Incremento 0052).
--
-- Não guarda a saída bruta do comando. Não substitui get_facts nem a descoberta.

CREATE TABLE device_napalm_interfaces (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  device_id        uuid NOT NULL,
  outcome          text NOT NULL CHECK (outcome IN ('sucesso', 'falha')),
  driver           text,
  source           text NOT NULL CHECK (source = 'get_interfaces'),
  interfaces       jsonb NOT NULL DEFAULT '[]'::jsonb,
  sanitized_error  text,
  correlation_id   text NOT NULL,
  collected_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_napalm_interfaces_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX device_napalm_interfaces_por_dispositivo
  ON device_napalm_interfaces (device_id, collected_at DESC);

ALTER TABLE device_napalm_interfaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_napalm_interfaces FORCE ROW LEVEL SECURITY;

CREATE POLICY device_napalm_interfaces_scope ON device_napalm_interfaces
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

COMMENT ON TABLE device_napalm_interfaces IS
  'Interfaces normalizadas de NAPALM get_interfaces. Sem configuração.';

GRANT SELECT, INSERT ON device_napalm_interfaces TO netops_app;
ALTER TABLE device_napalm_interfaces OWNER TO netops_owner;
