-- T162 · Expurgo por TIPO DE DADO (FR-018, SC-011).
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_owner`, como
-- `discard_expired.sql`, e pela mesma razão: decidir o que sai do banco é ato de
-- plataforma. A aplicação não tem DELETE em `session` nem em `alert` por acaso.
--
-- Cobre `session` e `alert`. **`audit_event` NÃO entra aqui**: a trilha tem
-- rotina própria (`discard_expired.sql`), que suspende o trigger de
-- imutabilidade dentro da transação — privilégio que não deve estar disponível
-- num script que também mexe em tabelas comuns. Misturar os dois faria uma
-- rotina de sessão carregar a chave da trilha.
--
-- **`execution_record` é RECUSADO**: a entidade nasce no Incremento 2. Expurgo
-- sem sujeito não é conservador, é mudo — apagaria zero linhas e reportaria
-- sucesso, que é o pior desfecho para uma rotina de retenção.
--
-- O QUE NUNCA VENCE:
--
--   * alerta ABERTO. Um alerta em aberto é trabalho pendente de alguém, e um
--     prazo não fecha incidente. Só `reconhecido` e `resolvido` são elegíveis —
--     alguém precisou VER antes de o registro poder sair.
--   * sessão ATIVA. Sai a que já foi revogada ou expirou; a que ainda vale
--     pertence a alguém que está usando o produto agora.
--
-- INTERRUPÇÃO NO MEIO: o evento de auditoria é gravado ANTES da remoção, na
-- mesma transação. Se a conexão cair entre um e outro, o COMMIT não acontece e
-- nada saiu — nem o registro, nem as linhas. Se cair depois do COMMIT, o que
-- saiu está descrito no evento. Em nenhuma ordem existe remoção sem registro.
--
-- Uso:
--   psql "$OWNER_URL" \
--     -v org_id=<uuid> -v scope_kind=session \
--     -v executor=nome.do.responsavel -v reason='retenção operacional' \
--     -f db/maintenance/purge_by_kind.sql
--
-- Os valores vão CRUS: `:'variavel'` faz o psql citar e escapar. Passar já
-- entre aspas duplicaria o quoting — o mesmo defeito corrigido em T119.

\set ON_ERROR_STOP on

BEGIN;

-- Parâmetros por tabela temporária: o psql NÃO interpola `:'variavel'` dentro
-- de `DO $$ ... $$`, e a primeira versão de dois scripts deste repositório
-- falhou exatamente assim, na primeira execução real.
CREATE TEMP TABLE _param ON COMMIT DROP AS
  SELECT :'org_id'::uuid      AS org_id,
         :'scope_kind'::text  AS scope_kind,
         :'executor'::text    AS executor,
         :'reason'::text      AS reason;

DO $$
DECLARE
  tipo text := (SELECT scope_kind FROM _param);
BEGIN
  IF tipo = 'execution_record' THEN
    RAISE EXCEPTION 'tipo_de_retencao_invalido: execution_record nasce no Incremento 2; '
                    'aceitos por este script: session, alert';
  END IF;
  IF tipo = 'audit_event' THEN
    RAISE EXCEPTION 'tipo_de_retencao_invalido: a trilha tem rotina própria; '
                    'use db/maintenance/discard_expired.sql';
  END IF;
  IF tipo NOT IN ('session', 'alert') THEN
    RAISE EXCEPTION 'tipo_de_retencao_invalido: aceitos session, alert';
  END IF;
END $$;

SELECT set_config('app.current_org', (SELECT org_id::text FROM _param), true);

-- A rotina varre todos os ambientes da organização, então o escopo de ambiente
-- não pode participar do recorte. Privilégio do papel dono, e só nesta transação.
SET LOCAL row_security = off;

-- Prazo do PRÓPRIO tipo. Sem este filtro, sessão herdaria o prazo da trilha e o
-- expurgo por tipo seria por tipo só no nome. `greatest` com o padrão da
-- organização e o da instalação porque **prevalece o mais longo** (FR-017): a
-- rotina não pode apagar antes do que a política mais longa permite.
CREATE TEMP TABLE _prazo ON COMMIT DROP AS
  SELECT greatest(
           coalesce((SELECT retention_days FROM retention_policy
                      WHERE org_id = (SELECT org_id FROM _param)
                        AND scope_kind = (SELECT scope_kind FROM _param)), 0),
           coalesce((SELECT retention_days FROM organization
                      WHERE id = (SELECT org_id FROM _param)), 0),
           90
         ) AS dias;

-- Inventário ANTES da remoção. É ele que descreve o alcance no evento, e é ele
-- que a remoção usa — apagar por predicado e contar depois deixaria a contagem
-- e o que saiu podendo divergir.
CREATE TEMP TABLE _alvo ON COMMIT DROP AS
  SELECT id, criado_em FROM (
    SELECT s.id, s.created_at AS criado_em
      FROM session s
     WHERE (SELECT scope_kind FROM _param) = 'session'
       AND s.active_org_id = (SELECT org_id FROM _param)
       -- Encerrada: revogada OU expirada. Sessão viva não é lixo, é alguém
       -- usando o produto agora.
       AND (s.revoked_at IS NOT NULL OR s.expires_at < now())
       AND coalesce(s.revoked_at, s.expires_at)
             < now() - ((SELECT dias FROM _prazo) || ' days')::interval
    UNION ALL
    SELECT a.id, a.first_seen_at
      FROM alert a
     WHERE (SELECT scope_kind FROM _param) = 'alert'
       AND a.org_id = (SELECT org_id FROM _param)
       -- Alerta ABERTO nunca vence: prazo não fecha incidente.
       AND a.state IN ('reconhecido', 'resolvido')
       -- Nem alerta cujo evento de auditoria ainda não foi drenado (T165):
       -- apagá-lo levaria embora a única cópia do que a trilha ainda não viu.
       AND a.audit_pending = false
       AND coalesce(a.resolved_at, a.first_seen_at)
             < now() - ((SELECT dias FROM _prazo) || ' days')::interval
  ) t;

DO $$
BEGIN
  IF (SELECT count(*) FROM _alvo) = 0 THEN
    RAISE NOTICE 'nada vencido para % nesta organização; nenhum evento gerado',
                 (SELECT scope_kind FROM _param);
  END IF;
END $$;

-- O evento PRIMEIRO, e na mesma transação. Remoção sem registro não existe em
-- nenhuma ordem de falha possível.
INSERT INTO audit_log
  (org_id, environment_id, actor_id, action, target_type, target_id,
   outcome, params_masked, correlation_id, retention_until)
SELECT
  (SELECT org_id FROM _param),
  -- O par de escopo é invariante (0016): a trilha exige ambiente quando há
  -- organização. Vai o ambiente ativo mais antigo da organização; o alcance
  -- real está descrito no corpo do evento, que é por organização.
  (SELECT id FROM environment
    WHERE org_id = (SELECT org_id FROM _param) ORDER BY created_at LIMIT 1),
  NULL,
  'retention.purge',
  (SELECT scope_kind FROM _param),
  NULL,
  'sucesso',
  jsonb_build_object(
    'scope_kind',  (SELECT scope_kind FROM _param),
    'policy_days', (SELECT dias FROM _prazo),
    'row_count',   (SELECT count(*) FROM _alvo),
    'period_from', (SELECT min(criado_em) FROM _alvo),
    'period_to',   (SELECT max(criado_em) FROM _alvo),
    'reason',      (SELECT reason FROM _param),
    'executor',    (SELECT executor FROM _param)
  ),
  gen_random_uuid()::text,
  'infinity'                 -- o registro do expurgo não é expurgável
WHERE EXISTS (SELECT 1 FROM _alvo);

DELETE FROM webhook_delivery d USING _alvo t
 WHERE (SELECT scope_kind FROM _param) = 'alert' AND d.alert_id = t.id;

DELETE FROM session s USING _alvo t
 WHERE (SELECT scope_kind FROM _param) = 'session' AND s.id = t.id;

DELETE FROM alert a USING _alvo t
 WHERE (SELECT scope_kind FROM _param) = 'alert' AND a.id = t.id;

COMMIT;
