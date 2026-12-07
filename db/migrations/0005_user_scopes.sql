-- T031/T033 · Pares organização+ambiente de um usuário, ANTES de haver escopo.
--
-- O problema: `user_membership` tem RLS sobre o par organização+ambiente, e no
-- login (e no seletor de escopo) ainda não existe par ativo para fixar. A
-- consulta direta devolveria conjunto vazio — o modo de falha seguro da RLS
-- funcionando, mas no único ponto do sistema em que ele impede o caminho
-- legítimo: ninguém consegue entrar.
--
-- A saída NÃO é afrouxar a política. É um ponto único, estreito e auditável que
-- responde exatamente uma pergunta: "de que pares este usuário participa?".
-- SECURITY DEFINER roda com o papel dono, então enxerga além da política; em
-- troca:
--   - devolve apenas identificadores de escopo e papel — nenhum dado de negócio;
--   - filtra por usuário ATIVO e organização ATIVA, para não abrir caminho de
--     entrada em tenant suspenso;
--   - não aceita nada além do id do usuário, então não há como pedir "os pares
--     de outra pessoa" sem já conhecer o id, que só a sessão do servidor tem.
--
-- search_path fixo: sem isso, um schema no caminho do chamador poderia
-- sequestrar os nomes de tabela dentro de uma função SECURITY DEFINER.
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
    JOIN app_user u     ON u.id = m.user_id
   WHERE m.user_id = p_user_id
     AND u.status = 'ativo'
     AND o.status = 'ativa'
   ORDER BY m.org_id, m.environment_id;
$$;

REVOKE ALL ON FUNCTION user_scopes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION user_scopes(uuid) TO netops_app;
