-- 0081 · Purge Batfish agendado: SELECT do dono + escopo via current_org().
--
-- Complementa a 0080. UPDATE sob FORCE RLS também aplica políticas SELECT;
-- sem SELECT gated por GUC+owner, o job `retention_purge` (sem escopo de
-- tenant) atualiza zero linhas. O escopo com cast cru de GUC vazio residual
-- no pool abortava o OR das políticas — usa current_org()/current_env().

drop policy if exists batfish_snapshot_retention_purge_select on batfish_snapshot;
drop policy if exists batfish_snapshot_scope on batfish_snapshot;

create policy batfish_snapshot_scope on batfish_snapshot
  for all
  using (
    org_id = current_org()
    and environment_id = current_env()
  )
  with check (
    org_id = current_org()
    and environment_id = current_env()
  );

create policy batfish_snapshot_retention_purge_select on batfish_snapshot
  for select
  using (
    current_setting('app.retention_purge', true) = 'on'
    and current_user = 'netops_owner'
  );

-- Reafirma UPDATE da 0080 (idempotente) após recriar o escopo.
drop policy if exists batfish_snapshot_retention_purge on batfish_snapshot;
create policy batfish_snapshot_retention_purge on batfish_snapshot
  for update
  using (
    current_setting('app.retention_purge', true) = 'on'
    and current_user = 'netops_owner'
  )
  with check (
    current_setting('app.retention_purge', true) = 'on'
    and current_user = 'netops_owner'
  );
