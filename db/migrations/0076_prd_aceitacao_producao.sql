-- 0076 · Aceitação PRD: escrita além do piloto lab, inventário Nautobot ampliado,
-- retenção agendada, views do copiloto (diffs/jobs/incidentes/docs).

-- 1) Playbooks deixam de ser forçados a lab_only=true (CHECK da 0043).
alter table automation_playbook drop constraint if exists ck_automation_playbook_lab_only;
comment on column automation_playbook.lab_only is
  'true = só inventário lab; false = alvo real permitido com aprovação/SoD/pré-check/auditoria.';

-- 2) Snapshot Batfish: configs efêmeras só para análise (purga por retenção).
alter table batfish_snapshot
  add column if not exists config_texts jsonb not null default '{}'::jsonb;
comment on column batfish_snapshot.config_texts is
  'Mapa hostname→config (texto) para pybatfish; efêmero — limpo pela rotina de retenção.';
-- UPDATE mínimo + função SECURITY DEFINER para a rotina agendada (RLS/BYPASS).
grant update (config_texts) on batfish_snapshot to netops_app;

create or replace function purge_batfish_config_texts_due()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update batfish_snapshot
     set config_texts = '{}'::jsonb
   where config_texts <> '{}'::jsonb
     and created_at < now() - interval '7 days';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function purge_batfish_config_texts_due() from public;
grant execute on function purge_batfish_config_texts_due() to netops_app;
-- netops_owner (migrate.ts) não pode transferir ownership para netops_admin.
-- SECURITY DEFINER sob netops_owner basta: a tabela é dele (0072).
alter function purge_batfish_config_texts_due() owner to netops_owner;

-- 3) Entidades Nautobot ampliadas (GET-only sync).
create table if not exists nautobot_interface (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organization(id),
  environment_id uuid not null references environment(id),
  device_id uuid,
  nautobot_id text not null,
  name text not null,
  enabled boolean,
  mtu integer,
  mac_address text,
  type_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, environment_id, nautobot_id)
);
alter table nautobot_interface enable row level security;
alter table nautobot_interface force row level security;
drop policy if exists nautobot_interface_tenant on nautobot_interface;
create policy nautobot_interface_tenant on nautobot_interface
  for all
  using (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  )
  with check (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  );
grant select, insert, update on nautobot_interface to netops_app;
alter table nautobot_interface owner to netops_owner;

create table if not exists nautobot_ip_address (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organization(id),
  environment_id uuid not null references environment(id),
  device_id uuid,
  nautobot_id text not null,
  address text not null,
  status text,
  dns_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, environment_id, nautobot_id)
);
alter table nautobot_ip_address enable row level security;
alter table nautobot_ip_address force row level security;
drop policy if exists nautobot_ip_address_tenant on nautobot_ip_address;
create policy nautobot_ip_address_tenant on nautobot_ip_address
  for all
  using (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  )
  with check (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  );
grant select, insert, update on nautobot_ip_address to netops_app;
alter table nautobot_ip_address owner to netops_owner;

create table if not exists nautobot_rack (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organization(id),
  environment_id uuid not null references environment(id),
  nautobot_id text not null,
  name text not null,
  site text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, environment_id, nautobot_id)
);
alter table nautobot_rack enable row level security;
alter table nautobot_rack force row level security;
drop policy if exists nautobot_rack_tenant on nautobot_rack;
create policy nautobot_rack_tenant on nautobot_rack
  for all
  using (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  )
  with check (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  );
grant select, insert, update on nautobot_rack to netops_app;
alter table nautobot_rack owner to netops_owner;

create table if not exists nautobot_platform_ref (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organization(id),
  environment_id uuid not null references environment(id),
  nautobot_id text not null,
  name text not null,
  manufacturer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, environment_id, nautobot_id)
);
alter table nautobot_platform_ref enable row level security;
alter table nautobot_platform_ref force row level security;
drop policy if exists nautobot_platform_ref_tenant on nautobot_platform_ref;
create policy nautobot_platform_ref_tenant on nautobot_platform_ref
  for all
  using (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  )
  with check (
    org_id = current_setting('app.current_org', true)::uuid
    and environment_id = current_setting('app.current_env', true)::uuid
  );
grant select, insert, update on nautobot_platform_ref to netops_app;
alter table nautobot_platform_ref owner to netops_owner;

-- 4) Job de retenção agendada.
insert into scheduled_job (name) values ('retention_purge')
on conflict (name) do nothing;

-- 5) Views copiloto: diff oxidized, jobs automação, incidentes, docs internas.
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
where d.archived_at is null;

create or replace view copilot_v_automation_job
with (security_invoker = true) as
select
  e.id::text as id,
  e.id::text as execution_id,
  e.plan_id::text as plan_id,
  e.status,
  coalesce(e.finished_at, e.started_at, e.created_at) as observed_at,
  ('Execução ' || e.status || coalesce(' job=' || e.awx_job_id, ''))::text as note
from automation_execution e;

create or replace view copilot_v_incident
with (security_invoker = true) as
select
  i.id::text as id,
  i.id::text as incident_id,
  i.title,
  i.severity,
  i.state as status,
  i.updated_at as observed_at,
  -- Sem cause_probable livre: evita narrativa de operador ir ao LLM sem redação.
  left(i.title, 240) as note
from ops_incident i;

create or replace view copilot_v_docs
with (security_invoker = true) as
select
  r.slug as id,
  r.slug as doc_id,
  r.title,
  now() as observed_at,
  left(r.summary, 240) as note
from (
  values
    ('acesso-e-bootstrap-admin', 'Acesso e bootstrap admin', 'Bootstrap de administrador e escopo.'),
    ('openbao-file-init', 'OpenBao modo file', 'Init, unseal e BAO_APP_TOKEN.'),
    ('copiloto', 'Copiloto', 'Consulta somente leitura com evidências.')
) as r(slug, title, summary);

grant select on copilot_v_config_diff to netops_app;
grant select on copilot_v_automation_job to netops_app;
grant select on copilot_v_incident to netops_app;
grant select on copilot_v_docs to netops_app;

insert into copilot_source_catalog (domain, rbac_action, view_name)
values
  ('config_diff', 'device.read', 'copilot_v_config_diff'),
  ('automation_job', 'automation.plan.read', 'copilot_v_automation_job'),
  ('incident', 'incident.read', 'copilot_v_incident'),
  ('docs', 'copilot.query', 'copilot_v_docs')
on conflict (domain) do update
  set rbac_action = excluded.rbac_action,
      view_name = excluded.view_name;
