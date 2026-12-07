-- 0064 · Leitura das intenções sem desfecho para consulta por awx_job_id.
--
-- Só SELECT. Não muda status, não relança e não busca job no AWX.
-- O papel da aplicação continua a decidir a associação, com RLS.

CREATE OR REPLACE FUNCTION list_rollback_intents_sem_desfecho()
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
   WHERE i.status IN ('pendente', 'tentativa_iniciada', 'resultado_incerto')
   ORDER BY i.created_at
   LIMIT 20;
$$;

ALTER FUNCTION list_rollback_intents_sem_desfecho() OWNER TO netops_admin;
REVOKE ALL ON FUNCTION list_rollback_intents_sem_desfecho() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_rollback_intents_sem_desfecho() TO netops_app;
