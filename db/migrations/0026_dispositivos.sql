-- 0026 · Dispositivos (Incremento 2, T417).

CREATE TABLE device (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                        uuid NOT NULL REFERENCES organization(id),
  environment_id                uuid NOT NULL REFERENCES environment(id),
  name                          text NOT NULL,
  management_address            text NOT NULL,
  management_port               integer NOT NULL DEFAULT 22 CHECK (management_port BETWEEN 1 AND 65535),
  vendor_id                     text NOT NULL REFERENCES vendor(id),
  platform_id                   text NOT NULL REFERENCES platform(id),
  site                          text NOT NULL DEFAULT '',
  operational_unit_id           uuid REFERENCES operational_unit(id),
  tags                          text[] NOT NULL DEFAULT '{}',
  origin                        text NOT NULL DEFAULT 'manual' CHECK (origin = 'manual'),
  inventory_state               text NOT NULL DEFAULT 'pending_reconciliation'
    CHECK (inventory_state = 'pending_reconciliation'),
  validation_state              text NOT NULL DEFAULT 'not_validated'
    CHECK (validation_state IN (
      'not_validated', 'validation_required', 'validating', 'validated', 'stale'
    )),
  credential_id                 uuid,
  credential_version_at_validation integer,
  last_validated_at             timestamptz,
  known_host_fingerprint        text,
  archived_at                   timestamptz,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT device_credencial_do_mesmo_escopo
    FOREIGN KEY (credential_id, org_id, environment_id)
    REFERENCES credential (id, org_id, environment_id),

  CONSTRAINT device_sem_credencial_embutida
    CHECK (
      management_address !~ '@'
      AND management_address !~* '^https?://'
    )
);

CREATE UNIQUE INDEX device_endereco_ativo_por_ambiente
  ON device (environment_id, management_address, management_port)
  WHERE archived_at IS NULL;

ALTER TABLE device ENABLE ROW LEVEL SECURITY;
ALTER TABLE device FORCE ROW LEVEL SECURITY;

CREATE POLICY device_scope ON device
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

COMMENT ON TABLE device IS
  'Equipamento sob gestão — origem manual, pendente reconciliação Nautobot (Inc 3).';

GRANT SELECT, INSERT, UPDATE ON device TO netops_app;

ALTER TABLE device OWNER TO netops_owner;
