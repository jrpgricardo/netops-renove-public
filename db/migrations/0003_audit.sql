-- T011 · Trilha somente-adição e imutável (FR-013, FR-014, FR-016, SR-004).
--
-- Duas barreiras, deliberadamente redundantes:
--   1. REVOKE UPDATE, DELETE — o privilégio simplesmente não existe;
--   2. trigger de bloqueio — cobre o caso de alguém conceder o privilégio de
--      volta numa migração futura, sem perceber o que está desfazendo.

CREATE TABLE audit_log (
  id             bigserial PRIMARY KEY,
  org_id         uuid REFERENCES organization(id),
  environment_id uuid REFERENCES environment(id),
  actor_id       uuid REFERENCES app_user(id),
  action         text NOT NULL,
  target_type    text,
  target_id      text,
  outcome        text NOT NULL CHECK (outcome IN ('permitido','negado','sucesso','falha')),
  -- FR-013: lista de PERMISSÃO por ação. Campo não declarado não chega aqui.
  params_masked  jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id text NOT NULL,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  retention_until timestamptz NOT NULL
);

CREATE INDEX audit_log_scope_time ON audit_log(org_id, environment_id, occurred_at DESC);
CREATE INDEX audit_log_retention ON audit_log(retention_until);

CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION
    'audit_log é somente-adição (FR-014, SR-004): % não é permitido', TG_OP;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_scope ON audit_log
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- A aplicação só acrescenta e lê. UPDATE e DELETE não são negados: não existem.
GRANT SELECT, INSERT ON audit_log TO netops_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO netops_app;
REVOKE UPDATE, DELETE ON audit_log FROM netops_app;
