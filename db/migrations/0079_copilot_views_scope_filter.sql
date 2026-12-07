-- 0079 · Filtro explícito de escopo nas views copiloto da aceitação PRD (0076/0077).
--
-- T642 / 0031: toda `copilot_v_*` precisa de `current_org()`/`current_env()` (ou
-- `current_setting`) na definição — defense-in-depth além de `security_invoker`
-- + RLS das tabelas base. 0076 criou config_diff/automation_job/incident sem
-- esse filtro; 0077 reescreveu docs como catálogo global sem escopo.
--
-- Docs: catálogo não-tenant; `IS NOT NULL` em current_org/env falha fechado
-- sem sessão (mesmo espírito das demais views).

create or replace view copilot_v_config_diff
with (security_invoker = true) as
select
  d.id::text as id,
  d.id::text as device_id,
  d.name as device_name,
  d.site,
  o.node_name as oxidized_node,
  o.node_group,
  o.updated_at as observed_at,
  ('Metadado Oxidized ' || coalesce(o.node_name, 'ausente') ||
   ' — diff textual exige leitura dedicada')::text as note
from device d
left join device_oxidized_node o on o.device_id = d.id
where d.archived_at is null
  and d.org_id = current_org()
  and d.environment_id = current_env();

create or replace view copilot_v_automation_job
with (security_invoker = true) as
select
  e.id::text as id,
  e.id::text as execution_id,
  e.plan_id::text as plan_id,
  e.status,
  coalesce(e.finished_at, e.started_at, e.created_at) as observed_at,
  ('Execução ' || e.status || coalesce(' job=' || e.awx_job_id, ''))::text as note
from automation_execution e
where e.org_id = current_org()
  and e.environment_id = current_env();

create or replace view copilot_v_incident
with (security_invoker = true) as
select
  i.id::text as id,
  i.id::text as incident_id,
  i.title,
  i.severity,
  i.state as status,
  i.updated_at as observed_at,
  left(i.title, 240) as note
from ops_incident i
where i.org_id = current_org()
  and i.environment_id = current_env();

create or replace view copilot_v_docs
with (security_invoker = true) as
select
  d.slug as id,
  d.slug as doc_id,
  d.title,
  d.updated_at as observed_at,
  left(d.summary, 240) as note
from copilot_doc d
where current_org() is not null
  and current_env() is not null;

grant select on copilot_v_config_diff to netops_app;
grant select on copilot_v_automation_job to netops_app;
grant select on copilot_v_incident to netops_app;
grant select on copilot_v_docs to netops_app;
