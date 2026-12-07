-- T012 · Prazo padrão de retenção por organização (FR-016).
-- A sobrescrita por tipo de dado e a cobertura de dados operacionais são do
-- 1A.2 (FR-017, FR-018 de lá): esta tabela nasce com o mínimo que o 1A.1 usa.

CREATE TABLE retention_policy (
  org_id         uuid PRIMARY KEY REFERENCES organization(id),
  scope_kind     text NOT NULL DEFAULT 'audit_event' CHECK (scope_kind = 'audit_event'),
  retention_days integer NOT NULL CHECK (retention_days > 0),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE retention_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY retention_scope ON retention_policy
  USING (org_id = current_org()) WITH CHECK (org_id = current_org());

GRANT SELECT ON retention_policy TO netops_app;
