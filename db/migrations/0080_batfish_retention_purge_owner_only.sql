-- 0080 · Retenção Batfish: política só para o dono (SECURITY DEFINER).
--
-- A 0078 liberava FOR ALL com `WITH CHECK (true)`, o que OR-ava com a política
-- de escopo e permitia INSERT fora do tenant mesmo com `app.retention_purge`
-- desligado. Além disso, qualquer sessão `netops_app` podia ligar o GUC e ler
-- ou alterar snapshots de outras organizações.
--
-- Correção: política só FOR UPDATE, exigindo GUC + `current_user = netops_owner`
-- (papel do SECURITY DEFINER). SELECT/INSERT continuam só pela política de escopo.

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
