-- T064 · Escopo para a sondagem de saúde (FR-036, ADR-0008).
--
-- O problema é o mesmo de `user_scopes`, por uma razão diferente: a sonda
-- precisa de um par organização+ambiente para gravar em `audit_log`, mas
-- `organization` e `environment` estão sob RLS pelo par ATIVO — e a sonda não
-- tem sessão, logo não tem par. Sem escopo, a consulta devolve vazio e a sonda
-- relataria "sem escopo para sondar" numa instalação cheia de organizações.
--
-- A saída não é afrouxar política. É um ponto único e estreito que responde
-- uma pergunta só: "existe algum par ativo onde eu possa tentar gravar?".
--
-- SECURITY DEFINER com search_path fixo, devolvendo APENAS dois
-- identificadores — nenhum nome, nenhum dado de negócio, nenhuma contagem que
-- permitisse inferir o tamanho de um tenant. `LIMIT 1` com ordenação estável
-- para que a sonda incida sempre no mesmo par, e não distribua ruído por toda
-- a base.
CREATE OR REPLACE FUNCTION probe_scope()
RETURNS TABLE (org_id uuid, environment_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT o.id, e.id
    FROM organization o
    JOIN environment e ON e.org_id = o.id
   WHERE o.status = 'ativa'
     AND e.status = 'ativo'
   ORDER BY o.created_at, e.created_at
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION probe_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION probe_scope() TO netops_app;
