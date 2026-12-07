-- Sessão WRITE vencida deixa de ocupar o índice único de status = 'ativa'.
-- O predicado do índice não pode usar now(): a linha precisa sair de 'ativa'.
-- Não reescreve 0048, 0052, 0053, 0055, 0056 nem 0059.

ALTER TABLE automation_sc134_write_session
  DROP CONSTRAINT IF EXISTS ck_sc134_write_session_status;
ALTER TABLE automation_sc134_write_session
  ADD CONSTRAINT ck_sc134_write_session_status
  CHECK (status IN ('ativa', 'revogada', 'expirada'));

ALTER TABLE automation_f2_cml_iosxe_write_session
  DROP CONSTRAINT IF EXISTS ck_f2_cml_iosxe_write_session_status;
ALTER TABLE automation_f2_cml_iosxe_write_session
  ADD CONSTRAINT ck_f2_cml_iosxe_write_session_status
  CHECK (status IN ('ativa', 'revogada', 'expirada'));

ALTER TABLE automation_f2_fortios_write_session
  DROP CONSTRAINT IF EXISTS ck_f2_fortios_write_session_status;
ALTER TABLE automation_f2_fortios_write_session
  ADD CONSTRAINT ck_f2_fortios_write_session_status
  CHECK (status IN ('ativa', 'revogada', 'expirada'));

COMMENT ON CONSTRAINT ck_sc134_write_session_status
  ON automation_sc134_write_session IS
  'ativa ocupa o índice único. revogada é ato do operador. expirada libera o slot quando ends_at passou.';
