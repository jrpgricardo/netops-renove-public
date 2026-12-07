import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import { resolverSegredoParaSync } from "@/lib/connectors/secret-bridge.js";
import type { Ator } from "@/lib/connectors/types.js";
import {
  clienteInventarioNautobot,
  type ClienteInventarioNautobot,
  type ItemInventarioNautobot,
  type RecursoInventarioNautobot,
} from "@/lib/connectors/inventory-client.js";
import { CanalDoWorkerError } from "@/lib/connectors/worker-client.js";
import type { EmissorDeClaim } from "@/lib/connectors/check.js";
import type { Scope } from "@/lib/scope/context.js";
import { mapearVendorPlataforma, portaPadrao } from "./catalog-map.js";
import {
  atualizarTagsDispositivo,
  upsertInterfaces,
  upsertIps,
  upsertPlatforms,
  upsertRacks,
  type ContadoresEntidades,
} from "./nautobot-entities.js";
import type { DispositivoRemoto, ResumoSync } from "./types.js";

const RECURSOS_AMPLIADOS: RecursoInventarioNautobot[] = [
  "interfaces",
  "ip_addresses",
  "racks",
  "platforms",
];

const CAMPOS_ESTRUTURAIS = ["name", "site"] as const;

export class SyncNautobotError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "SyncNautobotError";
  }
}

async function registrarConflito(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  syncRunId: string,
  deviceId: string,
  nautobotId: string,
  field: string,
  local: string | null,
  canonico: string | null,
): Promise<void> {
  await tx`
    insert into sync_conflict (
      org_id, environment_id, sync_run_id, device_id,
      nautobot_external_id, field_name, local_value, canonical_value
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${syncRunId}, ${deviceId},
      ${nautobotId}, ${field}, ${local}, ${canonico}
    )`;
  await recordAudit(tx, escopo, {
    action: "sync.conflict.detected",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      sync_run_id: syncRunId,
      device_id: deviceId,
      field_name: field,
      nautobot_external_id: nautobotId,
    },
    correlationId,
  });
}

function normalizarSite(site: string | null): string {
  return (site ?? "").trim().toLowerCase();
}

function normalizarIp(ip: string | null): string {
  if (!ip) return "";
  return ip.split("/")[0]?.trim() ?? "";
}

async function processarRemoto(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  syncRunId: string,
  remoto: DispositivoRemoto,
  contadores: { imported: number; linked: number; conflicts: number; candidates: number },
): Promise<void> {
  const mapeamento = mapearVendorPlataforma(remoto.manufacturer, remoto.model);
  if (!mapeamento) return;

  const endereco = normalizarIp(remoto.primaryIp);
  if (!endereco) return;

  const [porNb] = await tx<{ id: string; name: string; site: string }[]>`
    select id, name, site from device
     where nautobot_external_id = ${remoto.id}
       and archived_at is null`;

  if (porNb) {
    for (const campo of CAMPOS_ESTRUTURAIS) {
      const local = campo === "name" ? porNb.name : porNb.site;
      const canonico = campo === "name" ? remoto.name : (remoto.site ?? "");
      if (local !== canonico) {
        await registrarConflito(
          tx, escopo, atorId, correlationId, syncRunId,
          porNb.id, remoto.id, campo, local, canonico,
        );
        contadores.conflicts += 1;
        await tx`
          update device set inventory_state = 'conflict', updated_at = now()
           where id = ${porNb.id}`;
      }
    }
    await atualizarTagsDispositivo(tx, remoto.id, remoto.tags);
    return;
  }

  if (remoto.serial) {
    const [porSerial] = await tx<{ id: string; name: string; site: string; origin: string }[]>`
      select id, name, site, origin from device
       where lower(serial_number) = lower(${remoto.serial})
         and archived_at is null`;
    if (porSerial) {
      await tx`
        update device set
          nautobot_external_id = ${remoto.id},
          name = ${remoto.name},
          site = coalesce(${remoto.site ?? ""}, site),
          tags = case
            when ${remoto.tags.length} > 0 then ${remoto.tags}
            else tags
          end,
          inventory_state = 'reconciled',
          updated_at = now()
         where id = ${porSerial.id}`;
      contadores.linked += 1;
      await recordAudit(tx, escopo, {
        action: "device.reconcile",
        outcome: "sucesso",
        actorId: atorId,
        targetType: "device",
        targetId: porSerial.id,
        params: {
          device_id: porSerial.id,
          match_kind: "serial",
          nautobot_external_id: remoto.id,
        },
        correlationId,
      });
      return;
    }
  }

  const siteNorm = normalizarSite(remoto.site);
  const [porIpSite] = await tx<{ id: string; name: string }[]>`
    select id, name from device
     where management_address = ${endereco}
       and lower(site) = ${siteNorm}
       and archived_at is null
       and nautobot_external_id is null`;

  if (porIpSite) {
    const [existente] = await tx<{ id: string }[]>`
      select id from reconciliation_candidate
       where local_device_id = ${porIpSite.id}
         and nautobot_external_id = ${remoto.id}
         and status = 'pending'`;
    if (!existente) {
      await tx`
        insert into reconciliation_candidate (
          org_id, environment_id, sync_run_id, local_device_id,
          nautobot_external_id, match_kind, nautobot_name, nautobot_site, nautobot_address
        ) values (
          ${escopo.orgId}, ${escopo.environmentId}, ${syncRunId}, ${porIpSite.id},
          ${remoto.id}, 'ip_site', ${remoto.name}, ${remoto.site ?? ""}, ${endereco}
        )`;
      contadores.candidates += 1;
    }
    return;
  }

  const [novo] = await tx<{ id: string }[]>`
    insert into device (
      org_id, environment_id, name, management_address, management_port,
      vendor_id, platform_id, site, tags, origin, inventory_state,
      serial_number, nautobot_external_id, validation_state
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${remoto.name}, ${endereco},
      ${portaPadrao(mapeamento.platformId)},
      ${mapeamento.vendorId}, ${mapeamento.platformId}, ${remoto.site ?? ""},
      ${remoto.tags},
      'nautobot_import', 'reconciled', ${remoto.serial}, ${remoto.id}, 'not_validated'
    ) returning id`;
  contadores.imported += 1;
  await recordAudit(tx, escopo, {
    action: "device.import",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: novo!.id,
    params: {
      device_id: novo!.id,
      nautobot_external_id: remoto.id,
      sync_run_id: syncRunId,
    },
    correlationId,
  });
}

export async function executarSyncNautobot(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  connectorId: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteInventarioNautobot = clienteInventarioNautobot,
): Promise<ResumoSync | { recusado: true; motivo: string }> {
  const preparo = await sql.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
    await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
    const [con] = await tx<{ kind: string }[]>`
      select kind from connector where id = ${connectorId} and status = 'ativo'`;
    if (!con) return { recusado: true as const, motivo: "conector_inexistente" };
    if (con.kind !== "nautobot") return { recusado: true as const, motivo: "conector_nao_nautobot" };

    const ponte = await resolverSegredoParaSync(tx, escopo, ator, correlationId, connectorId);
    if (!ponte.ok) return { recusado: true as const, motivo: ponte.motivo };

    const [run] = await tx<{ id: string }[]>`
      insert into sync_run (
        org_id, environment_id, connector_id, status, correlation_id
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${connectorId}, 'running', ${correlationId}
      ) returning id`;

    await recordAudit(tx, escopo, {
      action: "connector.sync.start",
      outcome: "sucesso",
      actorId: ator.userId,
      targetType: "connector",
      targetId: connectorId,
      params: { connector_id: connectorId, sync_run_id: run!.id },
      correlationId,
    });

    return { ok: true as const, alvo: ponte.alvo, syncRunId: run!.id };
  });

  if ("recusado" in preparo) {
    return { recusado: true as const, motivo: preparo.motivo as string };
  }

  const { alvo, syncRunId } = preparo;
  const remotos: DispositivoRemoto[] = [];
  const ampliados: Partial<Record<RecursoInventarioNautobot, ItemInventarioNautobot[]>> = {};
  const limit = 50;
  let erro: string | null = null;

  async function paginar(
    claim: string,
    resource: RecursoInventarioNautobot,
  ): Promise<ItemInventarioNautobot[]> {
    const acumulado: ItemInventarioNautobot[] = [];
    let cursor = 0;
    for (;;) {
      const pagina = await cliente({
        claim,
        baseUrl: alvo.baseUrl,
        segredo: alvo.segredo,
        timeoutMs: alvo.timeoutMs,
        offset: cursor,
        limit,
        resource,
      });
      acumulado.push(...pagina.results);
      if (pagina.nextOffset === null) break;
      cursor = pagina.nextOffset;
    }
    return acumulado;
  }

  try {
    const claim = await emitirClaim({ escopo, correlationId });
    const dispositivos = await paginar(claim, "devices");
    for (const r of dispositivos) {
      if (!r.name) continue;
      remotos.push({
        id: r.id,
        name: r.name,
        serial: r.serial ?? null,
        primaryIp: r.primary_ip ?? null,
        site: r.site ?? null,
        manufacturer: r.manufacturer ?? null,
        model: r.model ?? null,
        status: r.status ?? null,
        tags: Array.isArray(r.tags) ? r.tags.slice(0, 32) : [],
      });
    }
    // Entidades ampliadas: falha parcial não aborta o sync de devices já lidos.
    for (const recurso of RECURSOS_AMPLIADOS) {
      try {
        ampliados[recurso] = await paginar(claim, recurso);
      } catch {
        ampliados[recurso] = [];
      }
    }
  } catch (e) {
    erro = e instanceof CanalDoWorkerError ? e.motivo : "sync_falhou";
  }

  const contadores = { imported: 0, linked: 0, conflicts: 0, candidates: 0 };
  const entidades: ContadoresEntidades = {
    interfaces: 0,
    ipAddresses: 0,
    racks: 0,
    platforms: 0,
  };

  return sql.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true)`;
    await tx`select set_config('app.current_env', ${escopo.environmentId}, true)`;
    if (!erro) {
      for (const remoto of remotos) {
        await processarRemoto(
          tx, escopo, ator.userId, correlationId, syncRunId, remoto, contadores,
        );
      }
      entidades.interfaces = await upsertInterfaces(
        tx, escopo, ampliados.interfaces ?? [],
      );
      entidades.ipAddresses = await upsertIps(
        tx, escopo, ampliados.ip_addresses ?? [],
      );
      entidades.racks = await upsertRacks(tx, escopo, ampliados.racks ?? []);
      entidades.platforms = await upsertPlatforms(
        tx, escopo, ampliados.platforms ?? [],
      );
    }

    const status: "succeeded" | "failed" = erro ? "failed" : "succeeded";
    await tx`
      update sync_run set
        status = ${status},
        finished_at = now(),
        imported_count = ${contadores.imported},
        linked_count = ${contadores.linked},
        conflict_count = ${contadores.conflicts},
        candidate_count = ${contadores.candidates},
        error_summary = ${erro}
       where id = ${syncRunId}`;

    await recordAudit(tx, escopo, {
      action: "connector.sync.finish",
      outcome: erro ? "falha" : "sucesso",
      actorId: ator.userId,
      targetType: "connector",
      targetId: connectorId,
      params: {
        connector_id: connectorId,
        sync_run_id: syncRunId,
        imported_count: contadores.imported,
        linked_count: contadores.linked,
        conflict_count: contadores.conflicts,
        candidate_count: contadores.candidates,
        interfaces_count: entidades.interfaces,
        ip_addresses_count: entidades.ipAddresses,
        racks_count: entidades.racks,
        platforms_count: entidades.platforms,
        error_summary: erro,
      },
      correlationId,
    });

    return {
      syncRunId: syncRunId,
      imported: contadores.imported,
      linked: contadores.linked,
      conflicts: contadores.conflicts,
      candidates: contadores.candidates,
      status,
      errorSummary: erro,
    };
  });
}
