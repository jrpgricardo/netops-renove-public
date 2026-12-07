-- T010 · Row-Level Security sobre o PAR organização e ambiente (FR-004, SR-001).
--
-- Por que no banco e não na aplicação: um WHERE esquecido em filtro de
-- aplicação vaza em silêncio. Com RLS, o mesmo esquecimento devolve conjunto
-- VAZIO. O modo de falha passa a ser seguro, e vira propriedade testável contra
-- banco real em vez de disciplina de revisão de código.
--
-- As duas variáveis são exigidas JUNTAS. Fixar uma e esquecer a outra é modo de
-- falha pior que esquecer as duas — por isso a política usa AND estrito, e a
-- ausência de qualquer uma resulta em nenhuma linha.

CREATE OR REPLACE FUNCTION current_org() RETURNS uuid AS $$
  SELECT nullif(current_setting('app.current_org', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION current_env() RETURNS uuid AS $$
  SELECT nullif(current_setting('app.current_env', true), '')::uuid;
$$ LANGUAGE sql STABLE;

-- Tabelas escopadas por organização E ambiente
ALTER TABLE credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE credential FORCE ROW LEVEL SECURITY;
CREATE POLICY credential_scope ON credential
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

ALTER TABLE user_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_membership FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_scope ON user_membership
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- Ambiente é escopado por organização, e filtra a si mesmo pelo ambiente ativo
-- apenas na leitura de detalhe; a listagem do seletor de escopo usa o caminho
-- de sessão, que roda sob a organização e não sob um ambiente específico.
ALTER TABLE environment ENABLE ROW LEVEL SECURITY;
ALTER TABLE environment FORCE ROW LEVEL SECURITY;
CREATE POLICY environment_scope ON environment
  USING (org_id = current_org())
  WITH CHECK (org_id = current_org());

ALTER TABLE operational_unit ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_unit FORCE ROW LEVEL SECURITY;
CREATE POLICY unit_scope ON operational_unit
  USING (org_id = current_org())
  WITH CHECK (org_id = current_org());

ALTER TABLE organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_scope ON organization
  USING (id = current_org())
  WITH CHECK (id = current_org());

-- O papel da aplicação NÃO tem BYPASSRLS. Explicitado aqui para que uma
-- alteração futura precise remover esta linha de propósito.
ALTER ROLE netops_app NOBYPASSRLS;
