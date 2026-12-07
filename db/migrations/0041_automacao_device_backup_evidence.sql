-- 0041 · W7-CorteB · evidência de backup recente para pré-check (D-5-B-07 A).
-- Somente-adição: metadados (quando/fonte), nunca conteúdo de configuração nem segredo.

CREATE TABLE automation_device_backup_evidence (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organization(id),
  environment_id   uuid NOT NULL REFERENCES environment(id),
  device_id        uuid NOT NULL REFERENCES device(id),
  captured_at      timestamptz NOT NULL,
  source           text NOT NULL DEFAULT 'operacional',
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_automation_device_backup_evidence_source
    CHECK (char_length(trim(source)) > 0)
);

CREATE INDEX automation_device_backup_evidence_device_captured
  ON automation_device_backup_evidence (org_id, environment_id, device_id, captured_at DESC);

ALTER TABLE automation_device_backup_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_device_backup_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_device_backup_evidence_scope ON automation_device_backup_evidence
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

GRANT SELECT, INSERT ON automation_device_backup_evidence TO netops_app;
REVOKE UPDATE, DELETE ON automation_device_backup_evidence FROM netops_app;

ALTER TABLE automation_device_backup_evidence OWNER TO netops_owner;

COMMENT ON TABLE automation_device_backup_evidence IS
  'Evidência de backup recente para pré-check de execução (D-5-B-07). Sem payload de config.';
