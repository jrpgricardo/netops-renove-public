-- 0019 · Consulta de identidade de evento para a deduplicação (B-016, FR-021).
--
-- O PROBLEMA, descoberto ao rodar a ingestão sob o papel de PRODUÇÃO.
--
-- `classificarLote` (T183) precisa reler os eventos que ela mesma gravou para
-- distinguir REENVIO de CONFLITO. Eventos originados no worker em escopo de
-- sistema — recusa de identidade, conflito de integridade, divergência de
-- escopo — têm `org_id` nulo, e a cláusula `USING` de `audit_scope` é restrita
-- ao par corrente desde a 0015, por decisão ratificada: gravar evento de sistema
-- é obrigação, LER é ato de plataforma.
--
-- Sem enxergá-los, a ingestão não reconhece o reenvio, tenta gravar de novo e
-- morre no índice único. O worker leria "erro" onde deveria ler "já recebi", e
-- ficaria reenviando para sempre.
--
-- A SOLUÇÃO, e por que ela não afrouxa nada.
--
-- Esta função responde a UMA pergunta — "estes identificadores já existem, e com
-- que conteúdo?" — e devolve APENAS o que a comparação exige: o identificador, o
-- hash e a versão da forma canônica. Nunca `params_masked`, nunca ator, nunca
-- ação, nunca escopo. Um hash não conta o que aconteceu; ele só permite dizer se
-- o que chegou agora é igual ao que chegou antes.
--
-- É o mesmo padrão de `user_scopes` e `probe_scope`: pergunta que precede ou
-- atravessa o escopo, com resposta mínima, dona de `netops_admin`. A regra
-- ratificada continua de pé — sessão de tenant não lê CONTEÚDO de evento de
-- sistema, aqui nem em lugar nenhum.

CREATE OR REPLACE FUNCTION audit_event_identity(p_event_ids text[])
RETURNS TABLE (event_id text, payload_hash text, payload_schema_version text)
LANGUAGE sql
STABLE
SECURITY DEFINER
-- `search_path` fixo: sem isto, quem chama poderia apontar `audit_log` para uma
-- tabela própria e fazer a função devolver o que quisesse.
SET search_path = public, pg_temp
AS $$
  SELECT a.event_id, a.payload_hash, a.payload_schema_version
    FROM audit_log a
   WHERE a.event_id = ANY(p_event_ids);
$$;

COMMENT ON FUNCTION audit_event_identity(text[]) IS
  'Identidade de evento para deduplicação (B-016, FR-021). Devolve APENAS id, '
  'hash e versão — nunca conteúdo, ator, ação ou escopo. Existe porque a '
  'ingestão precisa reconhecer o próprio reenvio em escopo de sistema, que a '
  'política de leitura da trilha esconde de sessão de tenant, por decisão.';

-- Ninguém além da aplicação. `PUBLIC` sairia com acesso por padrão, e uma
-- função `SECURITY DEFINER` aberta é uma porta que ninguém lembra de fechar.
REVOKE ALL ON FUNCTION audit_event_identity(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_event_identity(text[]) TO netops_app;

ALTER FUNCTION audit_event_identity(text[]) OWNER TO netops_admin;
