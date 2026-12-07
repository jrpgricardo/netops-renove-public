-- 0055 · F2 CML · estado do binding WRITE temporário na sessão.
-- Repouso permanece RO. Uma sessão ativa por device. Sem DELETE para a app.
-- Idempotente: ADD COLUMN IF NOT EXISTS / DROP CONSTRAINT IF EXISTS.

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD COLUMN IF NOT EXISTS binding_state text NOT NULL DEFAULT 'nenhum';

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD COLUMN IF NOT EXISTS binding_correlation_id text;

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD COLUMN IF NOT EXISTS binding_purpose text;

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD COLUMN IF NOT EXISTS execute_binding_consumed boolean NOT NULL DEFAULT false;

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD COLUMN IF NOT EXISTS rollback_binding_consumed boolean NOT NULL DEFAULT false;

ALTER TABLE automation_f2_cml_iosxe_write_session
  DROP CONSTRAINT IF EXISTS ck_f2_cml_binding_state;

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD CONSTRAINT ck_f2_cml_binding_state
  CHECK (binding_state IN (
    'nenhum',
    'write_temporario',
    'ro_restaurada',
    'inconsistente_bloqueado'
  ));

ALTER TABLE automation_f2_cml_iosxe_write_session
  DROP CONSTRAINT IF EXISTS ck_f2_cml_binding_purpose;

ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD CONSTRAINT ck_f2_cml_binding_purpose
  CHECK (binding_purpose IS NULL OR binding_purpose IN ('execute', 'rollback'));

CREATE UNIQUE INDEX IF NOT EXISTS automation_f2_cml_iosxe_write_session_one_active_device
  ON automation_f2_cml_iosxe_write_session (device_id)
  WHERE status = 'ativa' AND device_id IS NOT NULL;

COMMENT ON COLUMN automation_f2_cml_iosxe_write_session.binding_state IS
  'F2 CML: nenhum em repouso RO; write_temporario só na janela da transação; ro_restaurada após restore; inconsistente_bloqueado se o restore não voltar ao alias RO.';
