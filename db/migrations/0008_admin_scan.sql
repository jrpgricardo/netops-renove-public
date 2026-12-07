-- Fase 7 · Varredura de administradores por organização (FR-011).
--
-- `assertNotLastAdmin` com `kind: 'desativar'` promete varrer TODOS os pares
-- do usuário: a desativação alcança todos eles, então a checagem precisa
-- alcançar também. Só que `user_membership` está sob RLS pelo par ATIVO, e a
-- consulta enxergava exatamente um — a promessa não se cumpria, e desativar
-- alguém podia deixar OUTRO ambiente sem administrador sem que nada recusasse.
--
-- O defeito não aparecia nos testes anteriores porque todos montavam o cenário
-- dentro de um par só. Apareceu quando a rota de desativação (T068) exercitou
-- a varredura de verdade, com o usuário administrando dois ambientes.
--
-- Mesma forma de `user_scopes` e `probe_scope`: ponto único, estreito e
-- auditável, que responde uma pergunta só — "em que pares desta organização
-- este usuário é administrador, e quantos outros administradores há em cada
-- um?". Devolve contagem e identificador de ambiente, nenhum dado de negócio.
CREATE OR REPLACE FUNCTION admin_scan(p_org_id uuid, p_user_id uuid)
RETURNS TABLE (environment_id uuid, other_admins integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT m.environment_id,
         (SELECT count(*)::int
            FROM user_membership o
           WHERE o.org_id = m.org_id
             AND o.environment_id = m.environment_id
             AND o.role = 'admin_plataforma'
             AND o.user_id <> p_user_id) AS other_admins
    FROM user_membership m
   WHERE m.org_id = p_org_id
     AND m.user_id = p_user_id
     AND m.role = 'admin_plataforma';
$$;

REVOKE ALL ON FUNCTION admin_scan(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_scan(uuid, uuid) TO netops_app;
