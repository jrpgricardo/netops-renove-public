-- 0042 · Incremento 5 / Corte B · rotina de timeout de execução (D-5-B-08).
--
-- Timeout de 30 minutos na execução (timeout_at em automation_execution).
-- Execuções em status não-terminais com timeout_at <= now() transicionam para
-- 'falhou' (ou 'rollback_falhou' se estavam em rollback), e o plano associado
-- transiciona para 'falhou'.
--
-- netops_app chama; função roda como netops_admin (SECURITY DEFINER) para
-- varrer todos os pares sem diluir a política de RLS.

CREATE OR REPLACE FUNCTION timeout_automation_executions_due()
RETURNS TABLE (
  execution_id uuid,
  plan_id uuid,
  org_id uuid,
  environment_id uuid,
  old_status text,
  new_status text,
  awx_job_id text,
  compensates_execution_id uuid,
  timeout_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
    WITH candidates AS (
      SELECT e.id, e.status AS prev_status
        FROM automation_execution e
       WHERE e.status IN ('enfileirado', 'precheck', 'em_execucao', 'pos_checagem', 'rollback_pendente', 'rollback_em_execucao')
         AND e.timeout_at <= now()
         FOR UPDATE
    ),
    timed_out AS (
      UPDATE automation_execution e
         SET status = CASE
               WHEN c.prev_status IN ('rollback_pendente', 'rollback_em_execucao') THEN 'rollback_falhou'
               ELSE 'falhou'
             END,
             finished_at = now(),
             updated_at = now()
        FROM candidates c
       WHERE e.id = c.id
      RETURNING
        e.id AS execution_id,
        e.plan_id,
        e.org_id,
        e.environment_id,
        c.prev_status AS old_status,
        e.status AS new_status,
        e.awx_job_id,
        e.compensates_execution_id,
        e.timeout_at
    ),
    updated_plans AS (
      UPDATE automation_plan p
         SET status = 'falhou',
             updated_at = now()
        FROM timed_out t
       WHERE p.id = t.plan_id
         AND p.status IN ('em_execucao')
    )
    SELECT
      t.execution_id,
      t.plan_id,
      t.org_id,
      t.environment_id,
      t.old_status,
      t.new_status,
      t.awx_job_id,
      t.compensates_execution_id,
      t.timeout_at
    FROM timed_out t;
END;
$$;

ALTER FUNCTION timeout_automation_executions_due() OWNER TO netops_admin;
REVOKE ALL ON FUNCTION timeout_automation_executions_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION timeout_automation_executions_due() TO netops_app;

-- Grant DELETE no automation_vendor_write_limit para netops_app (necessário para substituição de limites)
GRANT DELETE ON automation_vendor_write_limit TO netops_app;

INSERT INTO scheduled_job (name)
VALUES ('automation_execution_timeout')
ON CONFLICT (name) DO NOTHING;
