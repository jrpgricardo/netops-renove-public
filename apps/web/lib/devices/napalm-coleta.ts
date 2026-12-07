import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { withScope } from "@/lib/scope/context.js";
import {
  prepararColeta,
  persistirFatosNapalm,
  persistirInterfacesNapalm,
} from "./napalm-facts.js";
import type { Ator } from "./types.js";
import type { EmissorDeClaim } from "./validate.js";
import {
  CanalDoWorkerError,
  clienteConjuntoNapalm,
  clienteRotasNapalm,
  clienteVizinhosNapalm,
  type ClienteConjuntoNapalm,
  type ClienteRotasNapalm,
  type ClienteVizinhosNapalm,
  type ItemConjuntoWorker,
  type OutcomeColeta,
  type RotasDoWorker,
  type VizinhosDoWorker,
} from "./worker-client.js";

const PREFIXO = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/;
export type GetterConjunto = "facts" | "interfaces" | "routes" | "neighbors";

export type ColetaGravada = {
  outcome: OutcomeColeta;
  driver: string | null;
  source: "get_route_to" | "get_bgp_neighbors" | "get_lldp_neighbors";
  routes: Record<string, unknown>[];
  neighbors: Record<string, unknown>[];
  sanitizedError: string | null;
  collectedAt: string;
};

type Linha = {
  outcome: OutcomeColeta;
  driver: string | null;
  source: "get_route_to" | "get_bgp_neighbors" | "get_lldp_neighbors";
  payload: unknown;
  sanitized_error: string | null;
  collected_at: Date;
};

function lista(valor: unknown): Record<string, unknown>[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
}

function paraColeta(linha: Linha, campo: "routes" | "neighbors"): ColetaGravada {
  const itens = lista(linha.payload);
  return {
    outcome: linha.outcome,
    driver: linha.driver,
    source: linha.source,
    routes: campo === "routes" ? itens : [],
    neighbors: campo === "neighbors" ? itens : [],
    sanitizedError: linha.sanitized_error,
    collectedAt: linha.collected_at.toISOString(),
  };
}

async function gravar(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  acao: "device.napalm_routes" | "device.napalm_neighbors",
  coluna: "routes" | "neighbors",
  source: "get_route_to" | "get_bgp_neighbors" | "get_lldp_neighbors",
  coleta: { outcome: OutcomeColeta; driver: string | null; sanitizedError: string | null; itens: Record<string, unknown>[] },
): Promise<ColetaGravada> {
  return withScope(sql, escopo, async (tx) => {
    const [linha] = coluna === "routes"
      ? await tx<Linha[]>`
          insert into device_napalm_routes (
            org_id, environment_id, device_id, outcome, driver, source, routes,
            sanitized_error, correlation_id
          ) values (
            ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${coleta.outcome},
            ${coleta.driver}, ${source}, ${tx.json(coleta.itens as postgres.JSONValue)},
            ${coleta.sanitizedError}, ${correlationId}
          )
          returning outcome, driver, source, routes as payload, sanitized_error, collected_at`
      : await tx<Linha[]>`
          insert into device_napalm_neighbors (
            org_id, environment_id, device_id, outcome, driver, source, neighbors,
            sanitized_error, correlation_id
          ) values (
            ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${coleta.outcome},
            ${coleta.driver}, ${source}, ${tx.json(coleta.itens as postgres.JSONValue)},
            ${coleta.sanitizedError}, ${correlationId}
          )
          returning outcome, driver, source, neighbors as payload, sanitized_error, collected_at`;
    await recordAudit(tx, escopo, {
      action: acao,
      outcome: coleta.outcome === "sucesso" ? "sucesso" : "falha",
      actorId: ator.userId,
      targetType: "device",
      targetId: deviceId,
      params: {
        device_id: deviceId,
        outcome: coleta.outcome,
        driver: coleta.driver,
        sanitized_error: coleta.sanitizedError,
        source,
      },
      correlationId,
    });
    return paraColeta(linha!, coluna);
  });
}

export async function lerUltimasRotas(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<ColetaGravada | null> {
  const [linha] = await tx<Linha[]>`
    select outcome, driver, source, routes as payload, sanitized_error, collected_at
      from device_napalm_routes
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  return linha ? paraColeta(linha, "routes") : null;
}

export async function lerUltimosVizinhos(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<ColetaGravada | null> {
  const [linha] = await tx<Linha[]>`
    select outcome, driver, source, neighbors as payload, sanitized_error, collected_at
      from device_napalm_neighbors
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  return linha ? paraColeta(linha, "neighbors") : null;
}

function indisponivel(source: "get_route_to" | "get_bgp_neighbors", itens: "routes" | "neighbors") {
  return {
    outcome: "falha" as const,
    durationMs: 0,
    sanitizedError: "coleta_indisponivel",
    driver: null,
    source,
    [itens]: [] as Record<string, unknown>[],
  };
}

export async function coletarRotasNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  prefixo: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteRotasNapalm = clienteRotasNapalm,
): Promise<ColetaGravada | { recusado: true; motivo: string }> {
  const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
  if (preparo.recusado) return preparo;
  if (!PREFIXO.test(prefixo)) {
    return gravar(sql, escopo, ator, correlationId, deviceId, "device.napalm_routes", "routes", "get_route_to", {
      outcome: "capacidade_nao_suportada",
      driver: null,
      sanitizedError: "capacidade_nao_suportada",
      itens: [],
    });
  }
  const jti = crypto.randomUUID();
  let coleta: RotasDoWorker;
  try {
    const claim = await emitirClaim({
      escopo, correlationId, deviceId,
      credentialVersion: preparo.alvo.credentialVersion, jti,
    });
    coleta = await cliente({ claim, alvo: preparo.alvo, timeoutMs: 8_000, prefixo });
  } catch (erro) {
    if (!(erro instanceof CanalDoWorkerError)) throw erro;
    coleta = { ...indisponivel("get_route_to", "routes"), source: "get_route_to", routes: [] };
  }
  return gravar(sql, escopo, ator, correlationId, deviceId, "device.napalm_routes", "routes", "get_route_to", {
    outcome: coleta.outcome,
    driver: coleta.driver,
    sanitizedError: coleta.sanitizedError,
    itens: coleta.routes,
  });
}

export async function coletarVizinhosNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceId: string,
  emitirClaim: EmissorDeClaim,
  cliente: ClienteVizinhosNapalm = clienteVizinhosNapalm,
  timeoutMs = 8_000,
): Promise<ColetaGravada | { recusado: true; motivo: string }> {
  const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
  if (preparo.recusado) return preparo;
  const jti = crypto.randomUUID();
  let coleta: VizinhosDoWorker;
  try {
    const claim = await emitirClaim({
      escopo, correlationId, deviceId,
      credentialVersion: preparo.alvo.credentialVersion, jti,
    });
    coleta = await cliente({ claim, alvo: preparo.alvo, timeoutMs });
  } catch (erro) {
    if (!(erro instanceof CanalDoWorkerError)) throw erro;
    coleta = { ...indisponivel("get_bgp_neighbors", "neighbors"), source: "get_bgp_neighbors", neighbors: [] };
  }
  const source = coleta.source === "get_lldp_neighbors" ? "get_lldp_neighbors" : "get_bgp_neighbors";
  return gravar(sql, escopo, ator, correlationId, deviceId, "device.napalm_neighbors", "neighbors", source, {
    outcome: coleta.outcome,
    driver: coleta.driver,
    sanitizedError: coleta.sanitizedError,
    itens: coleta.neighbors,
  });
}

export type LinhaConjunto = {
  deviceId: string;
  outcome: OutcomeColeta;
  source: string;
  sanitizedError: string | null;
  collectedAt: string | null;
};

export async function coletarConjuntoNapalm(
  sql: postgres.Sql,
  escopo: Scope,
  ator: Ator,
  correlationId: string,
  deviceIds: string[],
  getter: GetterConjunto,
  prefixo: string,
  emitirClaim: (jti: string) => Promise<string>,
  cliente: ClienteConjuntoNapalm = clienteConjuntoNapalm,
): Promise<LinhaConjunto[] | { recusado: true; motivo: string }> {
  if (deviceIds.length < 1 || deviceIds.length > 8) {
    return { recusado: true, motivo: "limite_excedido" };
  }
  if (getter === "routes" && !PREFIXO.test(prefixo)) {
    const recusas: LinhaConjunto[] = [];
    for (const deviceId of deviceIds) {
      const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
      if (preparo.recusado) {
        recusas.push({
          deviceId,
          outcome: "falha",
          source: "get_route_to",
          sanitizedError: preparo.motivo,
          collectedAt: null,
        });
        continue;
      }
      const gravado = await gravar(
        sql, escopo, ator, correlationId, deviceId,
        "device.napalm_routes", "routes", "get_route_to",
        {
          outcome: "capacidade_nao_suportada",
          driver: null,
          sanitizedError: "capacidade_nao_suportada",
          itens: [],
        },
      );
      recusas.push({
        deviceId,
        outcome: gravado.outcome,
        source: gravado.source,
        sanitizedError: gravado.sanitizedError,
        collectedAt: gravado.collectedAt,
      });
    }
    return recusas;
  }
  const prontos: { deviceId: string; alvo: Awaited<ReturnType<typeof prepararColeta>> & { recusado: false } }[] = [];
  const linhas: LinhaConjunto[] = [];
  for (const deviceId of deviceIds) {
    const preparo = await prepararColeta(sql, escopo, ator, correlationId, deviceId);
    if (preparo.recusado) {
      linhas.push({
        deviceId,
        outcome: "falha",
        source: getter,
        sanitizedError: preparo.motivo,
        collectedAt: null,
      });
      continue;
    }
    prontos.push({ deviceId, alvo: preparo });
  }
  if (prontos.length === 0) return linhas;
  let recebidos: ItemConjuntoWorker[];
  try {
    recebidos = await cliente({
      claim: await emitirClaim(crypto.randomUUID()),
      getter,
      prefixo,
      alvos: prontos.map((item) => item.alvo.alvo),
      timeoutMs: 8_000,
    });
  } catch (erro) {
    if (!(erro instanceof CanalDoWorkerError)) throw erro;
    return [
      ...linhas,
      ...prontos.map((item) => ({
        deviceId: item.deviceId,
        outcome: "falha" as const,
        source: getter,
        sanitizedError: "coleta_indisponivel",
        collectedAt: null,
      })),
    ];
  }
  for (const item of recebidos) {
    if (item.source === "get_route_to" || item.source === "get_bgp_neighbors") {
      const gravado = await gravar(
        sql, escopo, ator, correlationId, item.deviceId,
        item.source === "get_route_to" ? "device.napalm_routes" : "device.napalm_neighbors",
        item.source === "get_route_to" ? "routes" : "neighbors",
        item.source,
        {
          outcome: item.outcome,
          driver: item.driver,
          sanitizedError: item.sanitizedError,
          itens: item.source === "get_route_to" ? item.routes : item.neighbors,
        },
      );
      linhas.push({
        deviceId: item.deviceId,
        outcome: gravado.outcome,
        source: gravado.source,
        sanitizedError: gravado.sanitizedError,
        collectedAt: gravado.collectedAt,
      });
      continue;
    }
    if (item.source === "get_facts" && item.facts) {
      const gravado = await persistirFatosNapalm(
        sql, escopo, ator, correlationId, item.deviceId,
        { ...item.facts, durationMs: 0 },
      );
      linhas.push({
        deviceId: item.deviceId,
        outcome: gravado.outcome,
        source: "get_facts",
        sanitizedError: gravado.sanitizedError,
        collectedAt: gravado.collectedAt,
      });
      continue;
    }
    if (item.source === "get_interfaces") {
      const outcomeIface = item.outcome === "sucesso" || item.outcome === "falha" ? item.outcome : "falha";
      const gravado = await persistirInterfacesNapalm(
        sql, escopo, ator, correlationId, item.deviceId,
        {
          outcome: outcomeIface,
          durationMs: 0,
          sanitizedError: item.sanitizedError,
          driver: item.driver,
          source: "get_interfaces",
          interfaces: item.interfaces,
        },
      );
      linhas.push({
        deviceId: item.deviceId,
        outcome: gravado.outcome,
        source: gravado.source,
        sanitizedError: gravado.sanitizedError,
        collectedAt: gravado.collectedAt,
      });
      continue;
    }
    linhas.push({
      deviceId: item.deviceId,
      outcome: item.outcome,
      source: item.source,
      sanitizedError: item.sanitizedError,
      collectedAt: new Date().toISOString(),
    });
  }
  return linhas;
}
