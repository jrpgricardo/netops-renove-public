-- 0035 · Incremento 5 / Corte A · planos governados, sem execução.

CREATE TABLE automation_plan (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                 uuid NOT NULL REFERENCES organization(id),
  environment_id         uuid NOT NULL REFERENCES environment(id),
  created_by             uuid NOT NULL REFERENCES app_user(id),
  approved_by            uuid REFERENCES app_user(id),
  status                 text NOT NULL DEFAULT 'rascunho'
    CHECK (status IN ('rascunho', 'aguardando_aprovacao', 'requer_revisao',
                     'aprovado', 'reprovado', 'expirado', 'cancelado')),
  intent_text            text NOT NULL,
  plan_structured        jsonb NOT NULL,
  impact_summary         jsonb,
  conflict_count         integer NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
  has_blocking_conflicts boolean NOT NULL DEFAULT false,
  preview_hash           text,
  awareness_confirmed_at timestamptz,
  expires_at             timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_auto_aprovacao
    CHECK (approved_by IS NULL OR approved_by <> created_by)
);

CREATE TABLE automation_plan_conflict (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id      uuid NOT NULL REFERENCES automation_plan(id),
  org_id       uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),
  device_id    uuid REFERENCES device(id),
  description  text NOT NULL,
  severity     text NOT NULL CHECK (severity IN ('warning', 'error')),
  detected_at  timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION forbid_automation_plan_immutable_update()
RETURNS trigger AS $$
BEGIN
  IF NEW.plan_structured IS DISTINCT FROM OLD.plan_structured
     OR NEW.intent_text IS DISTINCT FROM OLD.intent_text
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'plano de automação imutável (D-5-07)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER automation_plan_immutable_fields
  BEFORE UPDATE ON automation_plan
  FOR EACH ROW EXECUTE FUNCTION forbid_automation_plan_immutable_update();

-- SR-085 · estados terminais não aceitam nova transição de status.
CREATE OR REPLACE FUNCTION forbid_automation_plan_terminal_transition()
RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('aprovado', 'reprovado', 'expirado', 'cancelado')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'plano terminal imutável (SR-085)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER automation_plan_terminal_status
  BEFORE UPDATE ON automation_plan
  FOR EACH ROW EXECUTE FUNCTION forbid_automation_plan_terminal_transition();

-- Job de expiração (D-5-03): netops_app chama; função roda como netops_admin
-- (BYPASSRLS) para varrer todos os pares sem diluir a política das tabelas.
CREATE OR REPLACE FUNCTION expire_automation_plans_due()
RETURNS TABLE (
  plan_id uuid,
  org_id uuid,
  environment_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
    UPDATE automation_plan p
       SET status = 'expirado', updated_at = now()
     WHERE p.status = 'aguardando_aprovacao'
       AND p.expires_at IS NOT NULL
       AND p.expires_at <= now()
    RETURNING p.id, p.org_id, p.environment_id, p.expires_at;
END;
$$;

ALTER FUNCTION expire_automation_plans_due() OWNER TO netops_admin;
REVOKE ALL ON FUNCTION expire_automation_plans_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION expire_automation_plans_due() TO netops_app;

ALTER TABLE automation_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_plan FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_plan_scope ON automation_plan
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE automation_plan_conflict ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_plan_conflict FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_plan_conflict_scope ON automation_plan_conflict
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

GRANT SELECT, INSERT ON automation_plan TO netops_app;
GRANT UPDATE (status, approved_by, expires_at, awareness_confirmed_at, updated_at)
  ON automation_plan TO netops_app;
REVOKE DELETE ON automation_plan FROM netops_app;
GRANT SELECT, INSERT ON automation_plan_conflict TO netops_app;
REVOKE UPDATE, DELETE ON automation_plan_conflict FROM netops_app;

ALTER TABLE automation_plan OWNER TO netops_owner;
ALTER TABLE automation_plan_conflict OWNER TO netops_owner;
