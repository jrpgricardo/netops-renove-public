-- T338 · Descarte por retenção dos resultados de verificação (FR-016, FR-017).
--
-- Irmão de `discard_expired.sql`, e deliberadamente NÃO o mesmo arquivo: a
-- trilha e o histórico de conector têm políticas próprias e prazos próprios, e
-- um script que apagasse os dois juntos faria mudar o prazo de um alterar o
-- outro sem que ninguém pedisse.
--
-- As três propriedades do descarte da trilha valem aqui igualmente:
--
--   1. Só sai o VENCIDO: o corte é `retention_until < now()`, gravado na
--      inserção a partir da política vigente naquele momento.
--   2. O EVENTO vem antes da remoção, na mesma transação. Falhou o registro,
--      nada é apagado — apagar primeiro e registrar depois abre a janela em que
--      o rastro se perde exatamente quando importa.
--   3. O evento de descarte NÃO é descartável: `retention_until = 'infinity'`.
--
-- ESTE ARQUIVO NÃO É EXECUTADO PELA APLICAÇÃO. Roda sob `netops_admin`, porque
-- `netops_app` não tem — e não deve ter — DELETE em `connector_check` (0021).
--
-- Uso:
--   psql "$ADMIN_URL" \
--     -v org_id="'<uuid>'" -v executor="'nome.do.responsavel'" \
--     -v reason="'retenção de 90 dias'" \
--     -f db/maintenance/discard_expired_connector_checks.sql

\set ON_ERROR_STOP on

BEGIN;

SELECT set_config('app.current_org', :org_id, true);

-- Como no descarte da trilha: a remoção varre TODOS os ambientes da
-- organização, e a política de escopo exige o par. `netops_admin` tem
-- BYPASSRLS, e é por isso que este script roda sob ele e não sob a aplicação.
SET LOCAL row_security = off;

CREATE TEMP TABLE descarte_conector ON COMMIT DROP AS
  SELECT id, environment_id, checked_at
    FROM connector_check
   WHERE org_id = :org_id
     AND retention_until < now();

DO $$
BEGIN
  IF (SELECT count(*) FROM descarte_conector) = 0 THEN
    RAISE NOTICE 'nada vencido para esta organização; nenhum evento gerado';
  END IF;
END $$;

INSERT INTO audit_log
  (org_id, environment_id, actor_id, action, target_type, target_id,
   outcome, params_masked, correlation_id, retention_until)
SELECT
  :org_id,
  (SELECT environment_id FROM descarte_conector ORDER BY checked_at LIMIT 1),
  NULL,
  'audit.retention_discard',
  'connector_check',
  NULL,
  'sucesso',
  jsonb_build_object(
    'period_from', (SELECT min(checked_at) FROM descarte_conector),
    'period_to',   (SELECT max(checked_at) FROM descarte_conector),
    'row_count',   (SELECT count(*) FROM descarte_conector),
    'policy_days', (
      SELECT coalesce(
        (SELECT retention_days FROM retention_policy
          WHERE org_id = :org_id AND scope_kind = 'connector_check'),
        (SELECT retention_days FROM organization WHERE id = :org_id),
        90)
    ),
    'reason',      :reason,
    'executor',    :executor
  ),
  gen_random_uuid()::text,
  'infinity'
WHERE EXISTS (SELECT 1 FROM descarte_conector);

DELETE FROM connector_check c
 USING descarte_conector d
 WHERE c.id = d.id;

COMMIT;
