import type postgres from "postgres";

export type CoberturaLocal = {
  dispositivos: number;
  comVinculoOxidized: number;
  comColetaNapalm: number;
  comFalhaNapalmRecente: number;
  /** Dispositivos com `nautobot_external_id` (sync/reconciliação). */
  sincronizadosNautobot: number;
  /** Dispositivos com credencial vinculada. */
  comCredencial: number;
  /** Sem nome, endereço, site ou credencial. */
  dadosIncompletos: number;
};

/** Contagens locais do escopo ativo (RLS). Não consulta Oxidized nem equipamento. */
export async function lerCoberturaLocal(tx: postgres.TransactionSql): Promise<CoberturaLocal> {
  const [total] = await tx<{ n: string }[]>`
    select count(*)::text as n from device where archived_at is null`;
  const [oxidized] = await tx<{ n: string }[]>`
    select count(*)::text as n from device_oxidized_node`;
  const [napalm] = await tx<{ n: string }[]>`
    select count(distinct device_id)::text as n from (
      select device_id from device_napalm_facts
      union
      select device_id from device_napalm_interfaces
      union
      select device_id from device_napalm_routes
      union
      select device_id from device_napalm_neighbors
    ) t`;
  const [falhas] = await tx<{ n: string }[]>`
    select count(distinct device_id)::text as n from (
      select distinct on (device_id) device_id, outcome
        from device_napalm_facts order by device_id, collected_at desc
    ) f where outcome = 'falha'`;
  const [sync] = await tx<{ n: string }[]>`
    select count(*)::text as n from device
     where archived_at is null and nautobot_external_id is not null`;
  const [cred] = await tx<{ n: string }[]>`
    select count(*)::text as n from device
     where archived_at is null and credential_id is not null`;
  const [incomp] = await tx<{ n: string }[]>`
    select count(*)::text as n from device
     where archived_at is null
       and (
         coalesce(trim(name), '') = ''
         or coalesce(trim(management_address), '') = ''
         or credential_id is null
         or coalesce(trim(site), '') = ''
       )`;
  return {
    dispositivos: Number(total?.n ?? 0),
    comVinculoOxidized: Number(oxidized?.n ?? 0),
    comColetaNapalm: Number(napalm?.n ?? 0),
    comFalhaNapalmRecente: Number(falhas?.n ?? 0),
    sincronizadosNautobot: Number(sync?.n ?? 0),
    comCredencial: Number(cred?.n ?? 0),
    dadosIncompletos: Number(incomp?.n ?? 0),
  };
}
