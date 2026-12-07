-- 0031 · T642 · Endurecer views `copilot_v_*` da 0029 (SR-001, SR-004).
--
-- Mesmo padrão de defesa em profundidade de `0030_copilot_validation_raw.sql`:
--   1. `security_invoker = true` — RLS avaliada como `netops_app`, não o dono;
--   2. filtro explícito por escopo via `current_org()` / `current_env()`.
--
-- Também endurece `current_org`/`current_env` (0002): em LANGUAGE sql STABLE o
-- planner pode inlinear e tipar o literal '' como uuid antes do nullif — com
-- GUC vazio ( Residual de SET LOCAL + COMMIT no pool) a consulta rebenta com
-- "invalid input syntax for type uuid" em vez de devolver conjunto vazio.
-- plpgsql impede o inline e preserva falha fechada.
--
-- `alert` (0013): leitura admite SISTEMA (NULL/NULL) OU par org+ambiente.
-- `audit_log` (0015): USING de leitura é só o par ativo — SYSTEM só no WITH CHECK.
-- Também recria `copilot_v_validation_raw` (0030) com o mesmo padrão.

CREATE OR REPLACE FUNCTION current_org() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v text := current_setting('app.current_org', true);
BEGIN
  IF v IS NULL OR v = '' THEN
    RETURN NULL;
  END IF;
  RETURN v::uuid;
END;
$$;

CREATE OR REPLACE FUNCTION current_env() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v text := current_setting('app.current_env', true);
BEGIN
  IF v IS NULL OR v = '' THEN
    RETURN NULL;
  END IF;
  RETURN v::uuid;
END;
$$;

-- Políticas Inc 3/4 que castavam current_setting::uuid sem nullif: com GUC ''
-- (residual de SET LOCAL) a leitura rebenta em vez de devolver vazio.
DROP POLICY IF EXISTS authorized_destination_scope ON authorized_destination;
CREATE POLICY authorized_destination_scope ON authorized_destination
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS device_scope ON device;
CREATE POLICY device_scope ON device
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS validation_attempt_scope ON validation_attempt;
CREATE POLICY validation_attempt_scope ON validation_attempt
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS discovery_result_scope ON discovery_result;
CREATE POLICY discovery_result_scope ON discovery_result
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS discovery_raw_scope ON discovery_raw;
CREATE POLICY discovery_raw_scope ON discovery_raw
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS sync_run_scope ON sync_run;
CREATE POLICY sync_run_scope ON sync_run
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS sync_conflict_scope ON sync_conflict;
CREATE POLICY sync_conflict_scope ON sync_conflict
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS reconciliation_candidate_scope ON reconciliation_candidate;
CREATE POLICY reconciliation_candidate_scope ON reconciliation_candidate
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS copilot_conversation_scope ON copilot_conversation;
CREATE POLICY copilot_conversation_scope ON copilot_conversation
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS copilot_message_scope ON copilot_message;
CREATE POLICY copilot_message_scope ON copilot_message
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP POLICY IF EXISTS copilot_query_audit_scope ON copilot_query_audit;
CREATE POLICY copilot_query_audit_scope ON copilot_query_audit
  FOR ALL
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

DROP VIEW IF EXISTS copilot_v_device;
CREATE VIEW copilot_v_device
WITH (security_invoker = true)
AS
SELECT
  id, name, site, management_address, management_port,
  vendor_id, platform_id, serial_number, origin,
  inventory_state, validation_state, nautobot_external_id,
  created_at, updated_at, last_validated_at,
  coalesce(last_validated_at, updated_at) AS observed_at
FROM device
WHERE archived_at IS NULL
  AND org_id = current_org()
  AND environment_id = current_env();

DROP VIEW IF EXISTS copilot_v_validation;
CREATE VIEW copilot_v_validation
WITH (security_invoker = true)
AS
SELECT
  id, device_id,
  verdict AS outcome,
  sanitized_error AS category,
  started_at, finished_at,
  coalesce(finished_at, started_at) AS observed_at
FROM validation_attempt
WHERE org_id = current_org()
  AND environment_id = current_env();

DROP VIEW IF EXISTS copilot_v_discovery;
CREATE VIEW copilot_v_discovery
WITH (security_invoker = true)
AS
SELECT
  id, device_id,
  'inventario' AS kind,
  nullif(
    concat_ws(' · ',
      nullif(reported_hostname, ''),
      nullif(reported_vendor, ''),
      nullif(reported_model, ''),
      nullif(os_version, ''),
      CASE WHEN serial_number IS NOT NULL THEN 'serial ' || serial_number END,
      CASE WHEN interface_count IS NOT NULL THEN interface_count || ' interface(s)' END,
      CASE WHEN partial THEN 'coleta parcial' END
    ),
    ''
  ) AS summary,
  collected_at AS observed_at
FROM discovery_result
WHERE org_id = current_org()
  AND environment_id = current_env();

DROP VIEW IF EXISTS copilot_v_alert;
CREATE VIEW copilot_v_alert
WITH (security_invoker = true)
AS
SELECT
  id, severity,
  state AS status,
  component, subject_id, runbook_ref,
  (CASE WHEN component = 'conector' THEN 'Conector' ELSE initcap(component) END
    || ' — ' || runbook_ref) AS title,
  first_seen_at, resolved_at, correlation_id,
  coalesce(resolved_at, first_seen_at) AS observed_at
FROM alert
WHERE
  (org_id IS NULL AND environment_id IS NULL)
  OR (org_id = current_org() AND environment_id = current_env());

DROP VIEW IF EXISTS copilot_v_connector;
CREATE VIEW copilot_v_connector
WITH (security_invoker = true)
AS
SELECT
  id, kind,
  regexp_replace(base_url, '^https://([^/]+).*$', '\1') AS host,
  status, last_state, consecutive_failures, last_check_at,
  coalesce(last_check_at, updated_at) AS observed_at
FROM connector
WHERE org_id = current_org()
  AND environment_id = current_env();

DROP VIEW IF EXISTS copilot_v_sync_run;
CREATE VIEW copilot_v_sync_run
WITH (security_invoker = true)
AS
SELECT
  id, connector_id, status,
  jsonb_build_object(
    'imported_count',  imported_count,
    'linked_count',    linked_count,
    'conflict_count',  conflict_count,
    'candidate_count', candidate_count,
    'error_summary',   error_summary
  ) AS summary,
  started_at, finished_at, correlation_id,
  coalesce(finished_at, started_at) AS observed_at
FROM sync_run
WHERE org_id = current_org()
  AND environment_id = current_env();

DROP VIEW IF EXISTS copilot_v_reconciliation_candidate;
CREATE VIEW copilot_v_reconciliation_candidate
WITH (security_invoker = true)
AS
SELECT
  id, status, local_device_id, nautobot_external_id,
  nautobot_name, nautobot_site, created_at, resolved_at,
  created_at AS observed_at
FROM reconciliation_candidate
WHERE org_id = current_org()
  AND environment_id = current_env();

-- Audit: política 0015 — USING de leitura é só o par ativo.
DROP VIEW IF EXISTS copilot_v_audit_summary;
CREATE VIEW copilot_v_audit_summary
WITH (security_invoker = true)
AS
SELECT
  id::text AS id,
  action, outcome, target_type, target_id,
  params_masked, correlation_id, occurred_at,
  occurred_at AS observed_at
FROM audit_log
WHERE org_id = current_org()
  AND environment_id = current_env();

-- Alinha validation_raw (0030) ao mesmo padrão à prova de GUC vazio.
DROP VIEW IF EXISTS copilot_v_validation_raw;
CREATE VIEW copilot_v_validation_raw
WITH (security_invoker = true)
AS
SELECT
  dr.id,
  dres.device_id,
  va.sanitized_error AS category,
  left(dr.content_redacted, 2048) AS excerpt,
  coalesce(dres.collected_at, dr.created_at) AS finished_at,
  coalesce(dres.collected_at, dr.created_at) AS observed_at
FROM discovery_raw dr
JOIN discovery_result dres ON dres.id = dr.discovery_result_id
JOIN validation_attempt va ON va.id = dres.validation_attempt_id
WHERE dr.retention_until > now()
  AND dr.org_id = current_org()
  AND dr.environment_id = current_env()
  AND dres.org_id = dr.org_id
  AND dres.environment_id = dr.environment_id
  AND va.org_id = dr.org_id
  AND va.environment_id = dr.environment_id;

GRANT SELECT ON
  copilot_v_device, copilot_v_validation, copilot_v_discovery, copilot_v_alert,
  copilot_v_connector, copilot_v_sync_run, copilot_v_reconciliation_candidate,
  copilot_v_audit_summary, copilot_v_validation_raw
TO netops_app;
