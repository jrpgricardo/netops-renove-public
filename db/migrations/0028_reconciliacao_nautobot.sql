-- 0028 · Reconciliação Nautobot somente-leitura (Incremento 3A).

-- ============================================================ device · expansão

ALTER TABLE device DROP CONSTRAINT IF EXISTS device_origin_check;
ALTER TABLE device DROP CONSTRAINT IF EXISTS device_inventory_state_check;

ALTER TABLE device
  ADD COLUMN IF NOT EXISTS serial_number text,
  ADD COLUMN IF NOT EXISTS nautobot_external_id text;

ALTER TABLE device
  ADD CONSTRAINT device_origin_check
    CHECK (origin IN ('manual', 'nautobot_import')),
  ADD CONSTRAINT device_inventory_state_check
    CHECK (inventory_state IN ('pending_reconciliation', 'reconciled', 'conflict'));

CREATE UNIQUE INDEX IF NOT EXISTS device_nautobot_externo_ativo
  ON device (environment_id, nautobot_external_id)
  WHERE archived_at IS NULL AND nautobot_external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS device_serial_ativo_por_ambiente
  ON device (environment_id, lower(serial_number))
  WHERE archived_at IS NULL
    AND serial_number IS NOT NULL
    AND btrim(serial_number) <> '';

COMMENT ON COLUMN device.nautobot_external_id IS
  'ID canônico no Nautobot — vínculo de reconciliação (Inc 3A).';
COMMENT ON COLUMN device.serial_number IS
  'Serial do equipamento; chave primária de match automático na sync.';

-- ============================================================ sync_run

CREATE TABLE sync_run (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id     uuid NOT NULL REFERENCES environment(id),
  connector_id     uuid NOT NULL REFERENCES connector(id),
  status           text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  imported_count   integer NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
  linked_count     integer NOT NULL DEFAULT 0 CHECK (linked_count >= 0),
  conflict_count   integer NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
  candidate_count  integer NOT NULL DEFAULT 0 CHECK (candidate_count >= 0),
  error_summary    text,
  correlation_id   text NOT NULL
);

ALTER TABLE sync_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_run FORCE ROW LEVEL SECURITY;

CREATE POLICY sync_run_scope ON sync_run
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

-- ============================================================ sync_conflict

CREATE TABLE sync_conflict (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                uuid NOT NULL REFERENCES organization(id),
  environment_id        uuid NOT NULL REFERENCES environment(id),
  sync_run_id           uuid NOT NULL REFERENCES sync_run(id) ON DELETE CASCADE,
  device_id             uuid NOT NULL REFERENCES device(id),
  nautobot_external_id  text NOT NULL,
  field_name            text NOT NULL,
  local_value           text,
  canonical_value       text,
  detected_at           timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE sync_conflict ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_conflict FORCE ROW LEVEL SECURITY;

CREATE POLICY sync_conflict_scope ON sync_conflict
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

-- ============================================================ reconciliation_candidate

CREATE TABLE reconciliation_candidate (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                uuid NOT NULL REFERENCES organization(id),
  environment_id        uuid NOT NULL REFERENCES environment(id),
  sync_run_id           uuid NOT NULL REFERENCES sync_run(id) ON DELETE CASCADE,
  local_device_id       uuid NOT NULL REFERENCES device(id),
  nautobot_external_id  text NOT NULL,
  match_kind            text NOT NULL CHECK (match_kind = 'ip_site'),
  status                text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'rejected')),
  nautobot_name         text NOT NULL,
  nautobot_site         text NOT NULL,
  nautobot_address      text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  resolved_at           timestamptz,
  resolved_by           uuid REFERENCES app_user(id)
);

ALTER TABLE reconciliation_candidate ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_candidate FORCE ROW LEVEL SECURITY;

CREATE POLICY reconciliation_candidate_scope ON reconciliation_candidate
  FOR ALL
  USING (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  )
  WITH CHECK (
    org_id = current_setting('app.current_org', true)::uuid
    AND environment_id = current_setting('app.current_env', true)::uuid
  );

CREATE UNIQUE INDEX reconciliation_candidate_pendente_unico
  ON reconciliation_candidate (environment_id, local_device_id, nautobot_external_id)
  WHERE status = 'pending';

GRANT SELECT, INSERT, UPDATE ON sync_run, sync_conflict, reconciliation_candidate TO netops_app;
ALTER TABLE sync_run OWNER TO netops_owner;
ALTER TABLE sync_conflict OWNER TO netops_owner;
ALTER TABLE reconciliation_candidate OWNER TO netops_owner;
