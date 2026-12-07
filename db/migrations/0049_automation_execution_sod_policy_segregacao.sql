-- 0049 · ADR-0039 opção C · D-5-B-02 condicionado por sod_policy (simetria ck_auto_aprovacao).
-- Trigger automation_execution_segregacao já existe (0038); só substituímos a função.

CREATE OR REPLACE FUNCTION forbid_automation_execution_same_requester()
RETURNS trigger AS $$
DECLARE
  v_plan_created_by uuid;
  v_sod_policy      text;
BEGIN
  SELECT created_by, sod_policy
    INTO v_plan_created_by, v_sod_policy
    FROM automation_plan
   WHERE id = NEW.plan_id;

  IF v_sod_policy = 'lab_rbac' THEN
    RETURN NEW;
  END IF;

  IF v_plan_created_by IS NOT NULL AND NEW.executed_by = v_plan_created_by THEN
    RAISE EXCEPTION 'executor não pode ser o solicitante do plano (D-5-B-02)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION forbid_automation_execution_same_requester() IS
  'D-5-B-02 + ADR-0039 C: executed_by=created_by negado salvo sod_policy=lab_rbac (simetria ck_auto_aprovacao).';
