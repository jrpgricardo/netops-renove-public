-- Incremento 4.1: seletor/login só listam ambientes ativos (decisão PM 2026-09-06).
-- Ambientes arquivados NÃO aparecem em user_scopes_detail nem em user_scopes.
-- user_scopes também passa a JOIN environment (antes só filtrava org/user).

CREATE OR REPLACE FUNCTION user_scopes(p_user_id uuid)
RETURNS TABLE (org_id uuid, environment_id uuid, role text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT m.org_id, m.environment_id, m.role
    FROM user_membership m
    JOIN organization o ON o.id = m.org_id
    JOIN environment e  ON e.id = m.environment_id
    JOIN app_user u     ON u.id = m.user_id
   WHERE m.user_id = p_user_id
     AND u.status = 'ativo'
     AND o.status = 'ativa'
     AND e.status = 'ativo'
   ORDER BY m.org_id, m.environment_id;
$$;

CREATE OR REPLACE FUNCTION user_scopes_detail(p_user_id uuid)
RETURNS TABLE (
  org_id uuid,
  environment_id uuid,
  role text,
  org_name text,
  env_name text,
  env_slug text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT m.org_id, m.environment_id, m.role,
         o.name, e.name, e.slug
    FROM user_membership m
    JOIN organization o ON o.id = m.org_id
    JOIN environment e  ON e.id = m.environment_id
    JOIN app_user u     ON u.id = m.user_id
   WHERE m.user_id = p_user_id
     AND u.status = 'ativo'
     AND o.status = 'ativa'
     AND e.status = 'ativo'
   ORDER BY o.name, e.name;
$$;

REVOKE ALL ON FUNCTION user_scopes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION user_scopes(uuid) TO netops_app;
ALTER FUNCTION user_scopes(uuid) OWNER TO netops_admin;

REVOKE ALL ON FUNCTION user_scopes_detail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION user_scopes_detail(uuid) TO netops_app;
ALTER FUNCTION user_scopes_detail(uuid) OWNER TO netops_admin;
