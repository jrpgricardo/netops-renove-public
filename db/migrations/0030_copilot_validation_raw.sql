-- 0030 · T641 · View Copiloto de saída bruta redigida (FR-010, ADR-0025).
--
-- Domínio `validation_raw` exige `device.raw_output.read`. A view NUNCA expõe
-- `content_redacted` integral: só um excerpt ≤ 2 KiB, já truncado no SQL.
--
-- `security_invoker=true` (PG15+): RLS das tabelas base é avaliada como o
-- papel que consulta (`netops_app`), não como o dono da view. O filtro
-- explícito por `current_setting` é defesa em profundinha (SR-001 / SR-004).

INSERT INTO copilot_source_catalog (domain, rbac_action, view_name) VALUES
  ('validation_raw', 'device.raw_output.read', 'copilot_v_validation_raw');

-- Allowlist (data-model.md `validation_attempt.raw`):
-- id, device_id, category, excerpt (≤2 KiB), finished_at / observed_at.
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
  AND dr.org_id = nullif(current_setting('app.current_org', true), '')::uuid
  AND dr.environment_id = nullif(current_setting('app.current_env', true), '')::uuid
  AND dres.org_id = dr.org_id
  AND dres.environment_id = dr.environment_id
  AND va.org_id = dr.org_id
  AND va.environment_id = dr.environment_id;

GRANT SELECT ON copilot_v_validation_raw TO netops_app;
