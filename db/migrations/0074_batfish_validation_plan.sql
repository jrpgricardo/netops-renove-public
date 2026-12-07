-- 0074 · B-046 · Vínculo opcional validação Batfish ↔ plano de automação.
-- Sem configuração bruta nem segredo. plan_id nulo = validação avulsa (workspace).

ALTER TABLE batfish_validation
  ADD COLUMN IF NOT EXISTS plan_id uuid NULL REFERENCES automation_plan(id);

CREATE INDEX IF NOT EXISTS batfish_validation_por_plano
  ON batfish_validation (plan_id, created_at DESC)
  WHERE plan_id IS NOT NULL;

COMMENT ON COLUMN batfish_validation.plan_id IS
  'Plano de automação associado (B-046); nulo = validação só no workspace.';
