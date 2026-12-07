/**
 * Persistência local das entidades Nautobot ampliadas (migração 0076).
 * Somente upsert sob RLS do par ativo — a origem continua sendo GET no worker.
 */
import type postgres from "postgres";
import type { Scope } from "@/lib/scope/context.js";
import type { ItemInventarioNautobot } from "@/lib/connectors/inventory-client.js";

export type ContadoresEntidades = {
  interfaces: number;
  ipAddresses: number;
  racks: number;
  platforms: number;
};

async function resolverDeviceId(
  tx: postgres.TransactionSql,
  nautobotDeviceId: string | null | undefined,
): Promise<string | null> {
  if (!nautobotDeviceId) return null;
  const [row] = await tx<{ id: string }[]>`
    select id from device
     where nautobot_external_id = ${nautobotDeviceId}
       and archived_at is null
     limit 1`;
  return row?.id ?? null;
}

export async function upsertInterfaces(
  tx: postgres.TransactionSql,
  escopo: Scope,
  itens: readonly ItemInventarioNautobot[],
): Promise<number> {
  let n = 0;
  for (const item of itens) {
    if (!item.id || !item.name) continue;
    const deviceId = await resolverDeviceId(tx, item.device_nautobot_id);
    await tx`
      insert into nautobot_interface (
        org_id, environment_id, device_id, nautobot_id, name,
        enabled, mtu, mac_address, type_label, updated_at
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${item.id}, ${item.name},
        ${item.enabled ?? null}, ${item.mtu ?? null}, ${item.mac_address ?? null},
        ${item.type_label ?? null}, now()
      )
      on conflict (org_id, environment_id, nautobot_id) do update set
        device_id = excluded.device_id,
        name = excluded.name,
        enabled = excluded.enabled,
        mtu = excluded.mtu,
        mac_address = excluded.mac_address,
        type_label = excluded.type_label,
        updated_at = now()`;
    n += 1;
  }
  return n;
}

export async function upsertIps(
  tx: postgres.TransactionSql,
  escopo: Scope,
  itens: readonly ItemInventarioNautobot[],
): Promise<number> {
  let n = 0;
  for (const item of itens) {
    if (!item.id || !item.address) continue;
    const deviceId = await resolverDeviceId(tx, item.device_nautobot_id);
    await tx`
      insert into nautobot_ip_address (
        org_id, environment_id, device_id, nautobot_id, address,
        status, dns_name, updated_at
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${item.id}, ${item.address},
        ${item.status ?? null}, ${item.dns_name ?? null}, now()
      )
      on conflict (org_id, environment_id, nautobot_id) do update set
        device_id = excluded.device_id,
        address = excluded.address,
        status = excluded.status,
        dns_name = excluded.dns_name,
        updated_at = now()`;
    n += 1;
  }
  return n;
}

export async function upsertRacks(
  tx: postgres.TransactionSql,
  escopo: Scope,
  itens: readonly ItemInventarioNautobot[],
): Promise<number> {
  let n = 0;
  for (const item of itens) {
    if (!item.id || !item.name) continue;
    await tx`
      insert into nautobot_rack (
        org_id, environment_id, nautobot_id, name, site, status, updated_at
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${item.id}, ${item.name},
        ${item.site ?? null}, ${item.status ?? null}, now()
      )
      on conflict (org_id, environment_id, nautobot_id) do update set
        name = excluded.name,
        site = excluded.site,
        status = excluded.status,
        updated_at = now()`;
    n += 1;
  }
  return n;
}

export async function upsertPlatforms(
  tx: postgres.TransactionSql,
  escopo: Scope,
  itens: readonly ItemInventarioNautobot[],
): Promise<number> {
  let n = 0;
  for (const item of itens) {
    if (!item.id || !item.name) continue;
    await tx`
      insert into nautobot_platform_ref (
        org_id, environment_id, nautobot_id, name, manufacturer, updated_at
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${item.id}, ${item.name},
        ${item.manufacturer ?? null}, now()
      )
      on conflict (org_id, environment_id, nautobot_id) do update set
        name = excluded.name,
        manufacturer = excluded.manufacturer,
        updated_at = now()`;
    n += 1;
  }
  return n;
}

/** Atualiza tags do device local quando o remoto Nautobot já traz tags. */
export async function atualizarTagsDispositivo(
  tx: postgres.TransactionSql,
  nautobotExternalId: string,
  tags: readonly string[],
): Promise<void> {
  if (tags.length === 0) return;
  await tx`
    update device set tags = ${[...tags]}, updated_at = now()
     where nautobot_external_id = ${nautobotExternalId}
       and archived_at is null`;
}
