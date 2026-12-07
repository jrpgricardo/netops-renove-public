-- 0078 · Purge de config_texts Batfish sob FORCE RLS (retenção).
--
-- netops_owner é NOBYPASSRLS e a tabela tem FORCE RLS: `SET row_security = off`
-- aborta (não bypassa). `ALTER … OWNER TO netops_admin` também falha sob
-- migrate.ts (owner não pode SET ROLE admin).
--
-- Solução: política PERMISSIVE adicional (FOR ALL) OR-ada com a de escopo,
-- liberada só quando o GUC transacional `app.retention_purge=on` está ligado
-- dentro do SECURITY DEFINER. netops_app continua sem BYPASSRLS.

drop policy if exists batfish_snapshot_retention_purge on batfish_snapshot;
create policy batfish_snapshot_retention_purge on batfish_snapshot
  for all
  using (current_setting('app.retention_purge', true) = 'on')
  with check (true);

create or replace function purge_batfish_config_texts_due()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  perform set_config('app.retention_purge', 'on', true);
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
alter function purge_batfish_config_texts_due() owner to netops_owner;
