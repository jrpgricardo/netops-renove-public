-- 0048 · T1265 · Sessão escrita SC-134 (server-side, auditada).
-- Nunca cookie/header/env como autorização. Fail-closed: sem linha ativa → 409.

CREATE TABLE automation_sc134_write_session (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id             uuid NOT NULL REFERENCES organization(id),
  environment_id     uuid NOT NULL REFERENCES environment(id),
  starts_at          timestamptz NOT NULL,
  ends_at            timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'ativa',
  authorized_by      uuid NOT NULL REFERENCES app_user(id),
  justification      text NOT NULL,
  backup_ref         text,
  device_id          uuid REFERENCES device(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at         timestamptz,
  revoked_by         uuid REFERENCES app_user(id),
  CONSTRAINT ck_sc134_write_session_status
    CHECK (status IN ('ativa', 'revogada')),
  CONSTRAINT ck_sc134_write_session_window
    CHECK (ends_at > starts_at),
  CONSTRAINT ck_sc134_write_session_justification
    CHECK (char_length(trim(justification)) >= 5)
);

CREATE INDEX automation_sc134_write_session_active
  ON automation_sc134_write_session (org_id, environment_id, status, starts_at, ends_at);

ALTER TABLE automation_sc134_write_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_sc134_write_session FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_sc134_write_session_scope ON automation_sc134_write_session
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

GRANT SELECT, INSERT, UPDATE ON automation_sc134_write_session TO netops_app;
REVOKE DELETE ON automation_sc134_write_session FROM netops_app;

ALTER TABLE automation_sc134_write_session OWNER TO netops_owner;

COMMENT ON TABLE automation_sc134_write_session IS
  'T1265/ADR-0038: sessão escrita SC-134 lab. Server-side; HW RouterOS VLAN exige linha ativa.';
