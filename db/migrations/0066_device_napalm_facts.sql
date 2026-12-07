-- 0066 · Última coleta NAPALM get_facts (Incremento 0052).
--
-- Não guarda saída bruta nem segredo. Não substitui discovery_result.

CREATE TABLE device_napalm_facts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  device_id        uuid NOT NULL,
  outcome          text NOT NULL CHECK (outcome IN ('sucesso', 'falha')),
  driver           text,
  hostname         text,
  fqdn             text,
  vendor           text,
  model            text,
  serial_number    text,
  os_version       text,
  uptime_seconds   bigint,
  interface_names  text[] NOT NULL DEFAULT '{}',
  sanitized_error  text,
  correlation_id   text NOT NULL,
  collected_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_napalm_facts_dispositivo
    FOREIGN KEY (device_id, org_id, environment_id)
    REFERENCES device (id, org_id, environment_id)
);

CREATE INDEX device_napalm_facts_por_dispositivo
  ON device_napalm_facts (device_id, collected_at DESC);

ALTER TABLE device_napalm_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_napalm_facts FORCE ROW LEVEL SECURITY;

CREATE POLICY device_napalm_facts_scope ON device_napalm_facts
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

COMMENT ON TABLE device_napalm_facts IS
  'Fatos normalizados de NAPALM get_facts. Sem configuração bruta.';

GRANT SELECT, INSERT ON device_napalm_facts TO netops_app;
ALTER TABLE device_napalm_facts OWNER TO netops_owner;
