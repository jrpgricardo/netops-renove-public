-- Linha known_hosts já conferida no launch CML HW.
-- O plano não guarda o pin; o POST de rollback só traz o motivo.
-- A coluna não entra no SELECT da API. A 0038 não é reescrita.
-- GRANT só desta coluna: os UPDATE anteriores permanecem.

ALTER TABLE automation_execution
  ADD COLUMN IF NOT EXISTS cml_ssh_known_host_entry text;

COMMENT ON COLUMN automation_execution.cml_ssh_known_host_entry IS
  'Linha known_hosts conferida no launch CML. Fora da resposta da API.';

GRANT UPDATE (cml_ssh_known_host_entry) ON automation_execution TO netops_app;
