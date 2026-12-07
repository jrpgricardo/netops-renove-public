-- T637 · Expurgo de conversas do Copiloto — retenção FIXA 90 dias (FR-013, SR-015).
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_owner`, como
-- `purge_by_kind.sql` e `discard_expired.sql`: decidir o que sai do banco é
-- ato de plataforma, e a aplicação não tem DELETE em `copilot_conversation`
-- nem em `copilot_message` por acaso (0029).
--
-- O PRAZO É FIXO EM 90 DIAS NESTE MVP (decisão PM 2026-09-02, data-model.md).
-- Configurável por organização é backlog B-022: `retention_policy.scope_kind`
-- continua limitado a `audit_event`/`session`/`alert` (0012), e estender esse
-- domínio para acomodar um prazo próprio do Copiloto é decisão que B-022 ainda
-- não tomou. Até lá, o expurgo usa o MESMO prazo para toda instalação — e essa
-- é a razão desta rotina não consultar `retention_policy`, ao contrário de
-- `purge_by_kind.sql`.
--
-- O QUE NUNCA VENCE: conversa dentro do prazo, mesmo ARQUIVADA. Arquivar é ato
-- do usuário (esconder da lista ativa); não é atalho de retenção, e as duas
-- coisas não podem ser confundidas ou o expurgo apagaria histórico que o
-- prazo ainda protege.
--
-- INTERRUPÇÃO NO MEIO: o evento `copilot.retention.purge` é gravado ANTES da
-- remoção, na mesma transação. Se a conexão cair entre um e outro, o COMMIT
-- não acontece e nada saiu — nem o registro, nem as linhas. Em nenhuma ordem
-- de falha existe remoção sem registro (mesmo raciocínio de `purge_by_kind.sql`).
--
-- Uso:
--   psql "$OWNER_URL" \
--     -v org_id=<uuid> \
--     -v executor=nome.do.responsavel -v reason='retenção operacional 90 dias' \
--     -f db/maintenance/purge_copilot_conversations.sql
--
-- Os valores vão CRUS: `:'variavel'` faz o psql citar e escapar. Passar já
-- entre aspas duplicaria o quoting (T119).

\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _param ON COMMIT DROP AS
  SELECT :'org_id'::uuid    AS org_id,
         :'executor'::text  AS executor,
         :'reason'::text    AS reason;

SELECT set_config('app.current_org', (SELECT org_id::text FROM _param), true);

-- A rotina varre TODOS os ambientes da organização, como a de sessão/alerta —
-- por isso o escopo de ambiente não participa do recorte. Privilégio do papel
-- dono, e só nesta transação.
SET LOCAL row_security = off;

-- Prazo fixo, não lido de `retention_policy` (ver cabeçalho). O valor mora
-- aqui e em `data-model.md` — os dois precisam mudar juntos se a decisão PM
-- mudar.
CREATE TEMP TABLE _prazo ON COMMIT DROP AS SELECT 90 AS dias;

-- Inventário ANTES da remoção — é ele que descreve o alcance no evento, e é
-- ele que a remoção usa. Vencida por CRIAÇÃO (FR-013): a conversa é uma
-- unidade só, e não faz sentido reter metade das mensagens porque a última
-- chegou depois.
CREATE TEMP TABLE _alvo ON COMMIT DROP AS
  SELECT c.id, c.created_at
    FROM copilot_conversation c
   WHERE c.org_id = (SELECT org_id FROM _param)
     AND c.created_at < now() - ((SELECT dias FROM _prazo) || ' days')::interval;

DO $$
BEGIN
  IF (SELECT count(*) FROM _alvo) = 0 THEN
    RAISE NOTICE 'nenhuma conversa do Copiloto vencida nesta organização; nenhum evento gerado';
  END IF;
END $$;

-- O evento PRIMEIRO, e na mesma transação. Campos conforme
-- ALLOWED_FIELDS['copilot.retention.purge'] em lib/audit/redact.ts — mudar um
-- lado sem o outro é o tipo de divergência que o gate de auditoria pega.
INSERT INTO audit_log
  (org_id, environment_id, actor_id, action, target_type, target_id,
   outcome, params_masked, correlation_id, retention_until)
SELECT
  (SELECT org_id FROM _param),
  -- O par de escopo é invariante (0016): a trilha exige ambiente quando há
  -- organização. Vai o ambiente ativo mais antigo; o alcance real está no
  -- corpo do evento, que é por organização — como em `purge_by_kind.sql`.
  (SELECT id FROM environment
    WHERE org_id = (SELECT org_id FROM _param) ORDER BY created_at LIMIT 1),
  NULL,
  'copilot.retention.purge',
  'copilot_conversation',
  NULL,
  'sucesso',
  jsonb_build_object(
    'row_count',   (SELECT count(*) FROM _alvo),
    'period_from', (SELECT min(created_at) FROM _alvo),
    'period_to',   (SELECT max(created_at) FROM _alvo),
    'policy_days', (SELECT dias FROM _prazo),
    'reason',      (SELECT reason FROM _param),
    'executor',    (SELECT executor FROM _param)
  ),
  gen_random_uuid()::text,
  'infinity'                 -- o registro do próprio expurgo não é expurgável
WHERE EXISTS (SELECT 1 FROM _alvo);

-- Mensagens saem com a conversa. O `ON DELETE CASCADE` da FK (0029) já
-- cobriria sozinho, mas a exclusão explícita mantém o alcance legível junto
-- ao evento acima — e não depende de ninguém lembrar que o cascade existe.
DELETE FROM copilot_message m USING _alvo t
 WHERE m.conversation_id = t.id;

DELETE FROM copilot_conversation c USING _alvo t
 WHERE c.id = t.id;

-- `copilot_query_audit` NÃO é expurgada aqui, de propósito: é métrica
-- denormalizada por CORRELATION_ID, não por conversa, e o mesmo turno pode
-- ter ocorrido sem `conversation_id` (pergunta avulsa). Sua retenção segue a
-- política padrão de auditoria (90 dias via `organization`/`retention_policy`)
-- e sai pela rotina de descarte da trilha, não por esta.

COMMIT;
