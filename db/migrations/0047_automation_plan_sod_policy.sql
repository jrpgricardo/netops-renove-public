-- 0047 · ADR-0039 opção C · sod_policy imutável em automation_plan.
--
-- lab_rbac: somente lab_routeros_vlan + (routeros, vlan) — definido pelo servidor.
-- strict: default fail-closed (simuladores, outros vendors, produção, ambíguo).
-- Cliente nunca define o valor. Backfill: todos os planos existentes → strict.

ALTER TABLE automation_plan
  ADD COLUMN IF NOT EXISTS sod_policy text NOT NULL DEFAULT 'strict';

ALTER TABLE automation_plan
  DROP CONSTRAINT IF EXISTS ck_automation_plan_sod_policy;

ALTER TABLE automation_plan
  ADD CONSTRAINT ck_automation_plan_sod_policy
  CHECK (sod_policy IN ('lab_rbac', 'strict'));

COMMENT ON COLUMN automation_plan.sod_policy IS
  'ADR-0039 C: lab_rbac | strict. Imutável; só servidor na criação. Default strict.';

-- Planos já existentes: política estrita (SoD Corte A/B).
UPDATE automation_plan SET sod_policy = 'strict' WHERE sod_policy IS DISTINCT FROM 'strict';

-- ck_auto_aprovacao: igualdade approved_by=created_by só sob lab_rbac.
ALTER TABLE automation_plan
  DROP CONSTRAINT IF EXISTS ck_auto_aprovacao;

ALTER TABLE automation_plan
  ADD CONSTRAINT ck_auto_aprovacao
  CHECK (
    approved_by IS NULL
    OR approved_by <> created_by
    OR sod_policy = 'lab_rbac'
  );

COMMENT ON CONSTRAINT ck_auto_aprovacao ON automation_plan IS
  'D-5-04 + ADR-0039 C: autoaprovação negada salvo sod_policy=lab_rbac.';

-- Imutabilidade: sod_policy não muda após INSERT.
CREATE OR REPLACE FUNCTION forbid_automation_plan_immutable_update()
RETURNS trigger AS $$
BEGIN
  IF NEW.plan_structured IS DISTINCT FROM OLD.plan_structured
     OR NEW.intent_text IS DISTINCT FROM OLD.intent_text
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.sod_policy IS DISTINCT FROM OLD.sod_policy THEN
    RAISE EXCEPTION 'plano de automação imutável (D-5-07)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
