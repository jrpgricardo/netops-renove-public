-- 0082 · Coleta NAPALM periódica e vizinho LLDP.
--
-- O agendador não tem sessão de tenant. A função roda como dono e a política
-- só abre SELECT quando o GUC está ligado E o usuário corrente é o dono:
-- a aplicação, mesmo setando o GUC, continua sem ver a outra organização.

alter table device_napalm_neighbors
  drop constraint device_napalm_neighbors_source_check;

alter table device_napalm_neighbors
  add constraint device_napalm_neighbors_source_check
  check (source in ('get_bgp_neighbors', 'get_lldp_neighbors'));

create policy device_napalm_coleta_select on device
  for select
  using (
    current_setting('app.napalm_coleta', true) = 'on'
    and current_user = 'netops_owner'
  );

create policy credential_napalm_coleta_select on credential
  for select
  using (
    current_setting('app.napalm_coleta', true) = 'on'
    and current_user = 'netops_owner'
  );

create policy membership_napalm_coleta_select on user_membership
  for select
  using (
    current_setting('app.napalm_coleta', true) = 'on'
    and current_user = 'netops_owner'
  );

create or replace function listar_alvos_coleta_napalm()
returns table (
  org_id uuid,
  environment_id uuid,
  device_id uuid,
  actor_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.napalm_coleta', 'on', true);
  return query
  select distinct on (d.id)
         d.org_id, d.environment_id, d.id, m.user_id
    from device d
    join credential c
      on c.id = d.credential_id
     and c.status = 'ativa'
    join user_membership m
      on m.org_id = d.org_id
     and m.environment_id = d.environment_id
     and m.role = 'admin_plataforma'
    join app_user u
      on u.id = m.user_id
     and u.status = 'ativo'
   where d.archived_at is null
     and d.platform_id in ('ios-xe', 'eos', 'junos', 'fortios', 'routeros')
   order by d.id;
end;
$$;

revoke all on function listar_alvos_coleta_napalm() from public;
grant execute on function listar_alvos_coleta_napalm() to netops_app;
alter function listar_alvos_coleta_napalm() owner to netops_owner;

insert into scheduled_job (name) values ('napalm_coleta')
  on conflict (name) do nothing;
