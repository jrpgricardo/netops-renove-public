-- T049 · Descarte por retenção (FR-016, SR-004, SC-003).
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_owner`, o
-- papel administrativo, porque `netops_app` não tem — e não deve ter — DELETE
-- em audit_log. Se algum dia este script funcionar sob o papel da aplicação,
-- é sinal de que uma migração devolveu um privilégio que precisa não existir.
--
-- Três propriedades que o desenho sustenta:
--
--   1. Só registros VENCIDOS saem: o corte é `retention_until < now()`,
--      calculado na gravação a partir da política vigente da organização.
--   2. O descarte gera evento — e o evento é gravado ANTES da remoção, na
--      mesma transação. Se a inserção falhar, nada é apagado. Apagar primeiro
--      e registrar depois abriria a janela em que o rastro do descarte se
--      perde exatamente quando mais importa.
--   3. O evento de descarte NUNCA é elegível a descarte. Seu
--      `retention_until` é 'infinity', então nenhuma execução futura deste
--      mesmo script pode alcançá-lo.
--
-- Uso:
--   psql "$OWNER_URL" \
--     -v org_id="'<uuid>'" -v executor="'nome.do.responsavel'" \
--     -v reason="'retenção contratual de 90 dias'" \
--     -f db/maintenance/discard_expired.sql
--
-- O trigger `audit_log_immutable` bloqueia UPDATE e DELETE em audit_log para
-- TODOS, inclusive o dono. Ele é suspenso apenas dentro desta transação, e
-- somente para a sessão corrente (`SET LOCAL`), voltando a valer no COMMIT.

\set ON_ERROR_STOP on

BEGIN;

-- Escopo da RLS: o descarte é por organização, uma execução por tenant. Sem
-- isto a política recusaria a leitura e o script apagaria zero linhas em
-- silêncio, que é o pior desfecho possível para uma rotina de retenção.
SELECT set_config('app.current_org', :org_id, true);

-- A remoção precisa varrer todos os ambientes da organização, então o escopo
-- de ambiente não pode participar do recorte. `audit_scope` exige os dois,
-- e por isso a rotina roda com a política desabilitada para esta transação —
-- privilégio que só o papel dono possui.
SET LOCAL row_security = off;

CREATE TEMP TABLE descarte_alvo ON COMMIT DROP AS
  SELECT id, environment_id, occurred_at
    FROM audit_log
   WHERE org_id = :org_id
     AND retention_until < now()
     -- Cinto e suspensório: o evento de descarte tem retention_until
     -- 'infinity' e já não passaria pelo filtro acima. A condição explícita
     -- deixa a intenção legível para quem revisar esta rotina depois.
     AND action <> 'audit.retention_discard';

-- Nada vencido: encerra sem gravar evento. Um registro de "descartei zero"
-- por execução transformaria a trilha em log de cron.
DO $$
BEGIN
  IF (SELECT count(*) FROM descarte_alvo) = 0 THEN
    RAISE NOTICE 'nada vencido para esta organização; nenhum evento gerado';
  END IF;
END $$;

-- O evento primeiro. Vai em UM ambiente da organização — o do registro mais
-- antigo alcançado — porque audit_log exige ambiente e o descarte é por
-- organização. O período e a contagem no corpo do evento é que descrevem o
-- alcance real.
INSERT INTO audit_log
  (org_id, environment_id, actor_id, action, target_type, target_id,
   outcome, params_masked, correlation_id, retention_until)
SELECT
  :org_id,
  (SELECT environment_id FROM descarte_alvo ORDER BY occurred_at LIMIT 1),
  NULL,                      -- executor humano fora da aplicação; vai em params
  'audit.retention_discard',
  'audit_log',
  NULL,
  'sucesso',
  jsonb_build_object(
    'period_from', (SELECT min(occurred_at) FROM descarte_alvo),
    'period_to',   (SELECT max(occurred_at) FROM descarte_alvo),
    'row_count',   (SELECT count(*) FROM descarte_alvo),
    'policy_days', (
      SELECT coalesce(
        -- scope_kind explícito desde 0012: a chave passou a ser o PAR
        -- (org_id, scope_kind), e sem o filtro esta subconsulta poderia
        -- devolver mais de uma linha e abortar o descarte. O descarte da
        -- trilha usa a política da trilha — comportamento idêntico ao que
        -- havia quando 'audit_event' era o único valor possível.
        (SELECT retention_days FROM retention_policy
          WHERE org_id = :org_id AND scope_kind = 'audit_event'),
        (SELECT retention_days FROM organization     WHERE id     = :org_id),
        90)
    ),
    'reason',      :reason,
    'executor',    :executor
  ),
  gen_random_uuid()::text,
  'infinity'                 -- FR-016: o evento de descarte não é descartável
WHERE EXISTS (SELECT 1 FROM descarte_alvo);

-- Só agora a remoção, e apenas do que foi inventariado acima. O trigger de
-- imutabilidade é suspenso pelo tempo estritamente necessário.
ALTER TABLE audit_log DISABLE TRIGGER audit_log_immutable;

DELETE FROM audit_log a
 USING descarte_alvo d
 WHERE a.id = d.id;

ALTER TABLE audit_log ENABLE TRIGGER audit_log_immutable;

COMMIT;
