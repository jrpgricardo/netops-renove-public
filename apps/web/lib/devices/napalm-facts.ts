import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { withScope } from "@/lib/scope/context.js";
import { resolverSegredoParaValidacao } from "./secret-bridge.js";
import type { Ator } from "./types.js";
import {
  CanalDoWorkerError,
  clienteFatosNapalm,
  clienteInterfacesNapalm,
  type ClienteFatosNapalm,
  type ClienteInterfacesNapalm,
  type FatosDoWorker,
  type InterfacesDoWorker,
} from "./worker-client.js";
import type { EmissorDeClaim } from "./validate.js";
import { capacidadePorPlataforma } from "./napalm-capacidade.js";

export type FatosGravados = {
  outcome: "sucesso" | "falha";
  driver: string | null;
  hostname: string | null;
  fqdn: string | null;
  vendor: string | null;
  model: string | null;
  serialNumber: string | null;
  osVersion: string | null;
  uptimeSeconds: number | null;
  interfaceNames: string[];
  sanitizedError: string | null;
  collectedAt: string;
};

type Linha = {
  outcome: "sucesso" | "falha";
  driver: string | null;
  hostname: string | null;
  fqdn: string | null;
  vendor: string | null;
  model: string | null;
  serial_number: string | null;
  os_version: string | null;
  uptime_seconds: string | null;
  interface_names: string[];
  sanitized_error: string | null;
  collected_at: Date;
};

function paraFatos(linha: Linha): FatosGravados {
  return {
    outcome: linha.outcome,
    driver: linha.driver,
    hostname: linha.hostname,
    fqdn: linha.fqdn,
    vendor: linha.vendor,
    model: linha.model,
    serialNumber: linha.serial_number,
    osVersion: linha.os_version,
    uptimeSeconds: linha.uptime_seconds === null ? null : Number(linha.uptime_seconds),
    interfaceNames: linha.interface_names ?? [],
    sanitizedError: linha.sanitized_error,
    collectedAt: linha.collected_at.toISOString(),
  };
}

export async function lerUltimosFatos(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<FatosGravados | null> {
  const [linha] = await tx<Linha[]>`
    select outcome, driver, hostname, fqdn, vendor, model, serial_number, os_version,
           uptime_seconds, interface_names, sanitized_error, collected_at
      from device_napalm_facts
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  return linha ? paraFatos(linha) : null;
}

export async function persistirFatosNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  fatos: FatosDoWorker,
): Promise<FatosGravados> {
  return withScope(sql, escopo, async (tx) => {
    const [linha] = await tx<Linha[]>`
      insert into device_napalm_facts (
        org_id, environment_id, device_id, outcome, driver, hostname, fqdn, vendor,
        model, serial_number, os_version, uptime_seconds, interface_names,
        sanitized_error, correlation_id
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${fatos.outcome},
        ${fatos.driver}, ${fatos.hostname}, ${fatos.fqdn}, ${fatos.vendor},
        ${fatos.model}, ${fatos.serialNumber}, ${fatos.osVersion}, ${fatos.uptimeSeconds},
        ${fatos.interfaceNames}, ${fatos.sanitizedError}, ${correlationId}
      )
      returning outcome, driver, hostname, fqdn, vendor, model, serial_number, os_version,
                uptime_seconds, interface_names, sanitized_error, collected_at`;
    await recordAudit(tx, escopo, {
      action: "device.napalm_facts",
      outcome: fatos.outcome === "sucesso" ? "sucesso" : "falha",
      actorId: ator.userId,
      targetType: "device",
      targetId: deviceId,
      params: {
        device_id: deviceId,
        outcome: fatos.outcome,
        driver: fatos.driver,
        sanitized_error: fatos.sanitizedError,
      },
      correlationId,
    });
    return paraFatos(linha!);
  });
}

export type InterfaceGravada = {
  name: string;
  isUp: boolean | null;
  isEnabled: boolean | null;
  description: string | null;
  lastFlapped: number | null;
  speed: number | null;
  mtu: number | null;
  macAddress: string | null;
};

export type InterfacesGravadas = {
  outcome: "sucesso" | "falha";
  driver: string | null;
  source: "get_interfaces";
  interfaces: InterfaceGravada[];
  sanitizedError: string | null;
  collectedAt: string;
};

function comoInterfaces(valor: unknown): InterfaceGravada[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const linha = item as Record<string, unknown>;
    if (typeof linha.name !== "string") return [];
    return [{
      name: linha.name,
      isUp: typeof linha.is_up === "boolean" ? linha.is_up : null,
      isEnabled: typeof linha.is_enabled === "boolean" ? linha.is_enabled : null,
      description: typeof linha.description === "string" ? linha.description : null,
      lastFlapped: typeof linha.last_flapped === "number" ? linha.last_flapped : null,
      speed: typeof linha.speed === "number" ? linha.speed : null,
      mtu: typeof linha.mtu === "number" ? linha.mtu : null,
      macAddress: typeof linha.mac_address === "string" ? linha.mac_address : null,
    }];
  });
}

export async function lerUltimasInterfaces(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<InterfacesGravadas | null> {
  const [linha] = await tx<{
    outcome: "sucesso" | "falha";
    driver: string | null;
    source: "get_interfaces";
    interfaces: unknown;
    sanitized_error: string | null;
    collected_at: Date;
  }[]>`
    select outcome, driver, source, interfaces, sanitized_error, collected_at
      from device_napalm_interfaces
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  if (!linha) return null;
  return {
    outcome: linha.outcome,
    driver: linha.driver,
    source: "get_interfaces",
    interfaces: comoInterfaces(linha.interfaces),
    sanitizedError: linha.sanitized_error,
    collectedAt: linha.collected_at.toISOString(),
  };
}

export async function persistirInterfacesNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  coleta: InterfacesDoWorker,
): Promise<InterfacesGravadas> {
  return withScope(sql, escopo, async (tx) => {
    const [linha] = await tx<{
      outcome: "sucesso" | "falha";
      driver: string | null;
      source: "get_interfaces";
      interfaces: unknown;
      sanitized_error: string | null;
      collected_at: Date;
    }[]>`
      insert into device_napalm_interfaces (
        org_id, environment_id, device_id, outcome, driver, source, interfaces,
        sanitized_error, correlation_id
      ) values (
        ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${coleta.outcome},
        ${coleta.driver}, 'get_interfaces', ${tx.json(coleta.interfaces.map((item) => ({
          name: item.name,
          is_up: item.isUp,
          is_enabled: item.isEnabled,
          description: item.description,
          last_flapped: item.lastFlapped,
          speed: item.speed,
          mtu: item.mtu,
          mac_address: item.macAddress,
        })))},
        ${coleta.sanitizedError}, ${correlationId}
      )
      returning outcome, driver, source, interfaces, sanitized_error, collected_at`;
    await recordAudit(tx, escopo, {
      action: "device.napalm_interfaces",
      outcome: coleta.outcome === "sucesso" ? "sucesso" : "falha",
      actorId: ator.userId,
      targetType: "device",
      targetId: deviceId,
      params: {
        device_id: deviceId,
        outcome: coleta.outcome,
        driver: coleta.driver,
        sanitized_error: coleta.sanitizedError,
        source: "get_interfaces",
      },
      correlationId,
    });
    return {
      outcome: linha!.outcome,
      driver: linha!.driver,
      source: "get_interfaces",
      interfaces: comoInterfaces(linha!.interfaces),
      sanitizedError: linha!.sanitized_error,
      collectedAt: linha!.collected_at.toISOString(),
    };
  });
}

export async function prepararColeta(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
) {
  const preparo = await withScope(sql, escopo, (tx) =>
    resolverSegredoParaValidacao(tx, escopo, ator, correlationId, deviceId),
  );
  if (!preparo.ok) return { recusado: true as const, motivo: preparo.motivo };
  if (!capacidadePorPlataforma(preparo.alvo.platformId).suportada) {
    return { recusado: true as const, motivo: "plataforma_nao_suportada" };
  }
  const metodosOk = new Set(["ssh_password", "ssh_key", "https_basic", "api_token"]);
  if (!metodosOk.has(preparo.alvo.authMethod)) {
    return { recusado: true as const, motivo: "metodo_incompativel" };
  }
  return { recusado: false as const, alvo: preparo.alvo };
}

export async function coletarInterfacesNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteInterfacesNapalm = clienteInterfacesNapalm,
  timeoutMs = 8_000,
): Promise<InterfacesGravadas | { recusado: true; motivo: string }> {
  const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
  if (preparo.recusado) return preparo;
  const jti = crypto.randomUUID();
  let coleta: InterfacesDoWorker;
  try {
    const claim = await emitirClaim({
      escopo,
      correlationId,
      deviceId,
      credentialVersion: preparo.alvo.credentialVersion,
      jti,
    });
    coleta = await cliente({ claim, alvo: preparo.alvo, timeoutMs });
  } catch (erro) {
    if (!(erro instanceof CanalDoWorkerError)) throw erro;
    coleta = {
      outcome: "falha",
      durationMs: 0,
      sanitizedError: "coleta_indisponivel",
      driver: null,
      source: "get_interfaces",
      interfaces: [],
    };
  }
  return persistirInterfacesNapalm(sql, escopo, ator, correlationId, deviceId, coleta);
}

export async function coletarFatosNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteFatosNapalm = clienteFatosNapalm,
  timeoutMs = 8_000,
): Promise<FatosGravados | { recusado: true; motivo: string }> {
  const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
  if (preparo.recusado) return preparo;

  const jti = crypto.randomUUID();
  let fatos: FatosDoWorker;
  try {
    const claim = await emitirClaim({
      escopo,
      correlationId,
      deviceId,
      credentialVersion: preparo.alvo.credentialVersion,
      jti,
    });
    fatos = await cliente({ claim, alvo: preparo.alvo, timeoutMs });
  } catch (erro) {
    if (erro instanceof CanalDoWorkerError) {
      fatos = {
        outcome: "falha",
        durationMs: 0,
        sanitizedError: "coleta_indisponivel",
        driver: null,
        hostname: null,
        fqdn: null,
        vendor: null,
        model: null,
        serialNumber: null,
        osVersion: null,
        uptimeSeconds: null,
        interfaceNames: [],
      };
    } else {
      throw erro;
    }
  }
  return persistirFatosNapalm(sql, escopo, ator, correlationId, deviceId, fatos);
}
