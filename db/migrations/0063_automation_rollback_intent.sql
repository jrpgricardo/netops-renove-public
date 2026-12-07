-- 0063 · B-048 · intenção durável do rollback automático.
--
-- Uma linha por execução de ida. Nasce na mesma transação do callback que
-- confirma pos_checagem_falhou. Não guarda segredo, token, Authorization
-- nem payload. Não é fila geral nem reconciliador do AWX.
-- Não reescreve migrações anteriores.

CREATE TABLE automation_rollback_intent (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organization(id),
  environment_id  uuid NOT NULL REFERENCES environment(id),
  execution_id    uuid NOT NULL REFERENCES automation_execution(id),
  correlation_id  text NOT NULL,
  status          text NOT NULL CHECK (status IN (
    'pendente',
    'tentativa_iniciada',
    'launch_confirmado',
    'resultado_incerto',
    'recusa_definitiva'
  )),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (execution_id)
);

COMMENT ON TABLE automation_rollback_intent IS
  'Intenção de compensação automática (B-048). Chave única: execution_id da ida. Sem segredo.';

COMMENT ON COLUMN automation_rollback_intent.status IS
  'pendente pode ser retomada. tentativa_iniciada e resultado_incerto não voltam a pendente e não repetem o launch.';

CREATE INDEX automation_rollback_intent_pendente
  ON automation_rollback_intent (created_at)
  WHERE status = 'pendente';

ALTER TABLE automation_rollback_intent ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_rollback_intent FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_rollback_intent_scope ON automation_rollback_intent
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_rollback_intent OWNER TO netops_owner;

GRANT SELECT, INSERT ON automation_rollback_intent TO netops_app;
GRANT UPDATE (status, updated_at) ON automation_rollback_intent TO netops_app;
REVOKE DELETE ON automation_rollback_intent FROM netops_app;

-- Lista só pendentes, em todos os pares, para o ciclo do agendador retomar
-- depois que a transação do callback já fechou. Não muda status: o claim
-- continua no papel da aplicação, com RLS.
CREATE OR REPLACE FUNCTION list_rollback_intents_pendentes()
RETURNS TABLE (
  id uuid,
  org_id uuid,
  environment_id uuid,
  execution_id uuid,
  correlation_id text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i.org_id, i.environment_id, i.execution_id, i.correlation_id
    FROM automation_rollback_intent i
   WHERE i.status = 'pendente'
   ORDER BY i.created_at
   LIMIT 20;
$$;

ALTER FUNCTION list_rollback_intents_pendentes() OWNER TO netops_admin;
REVOKE ALL ON FUNCTION list_rollback_intents_pendentes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_rollback_intents_pendentes() TO netops_app;
