import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import type {
  LivePrecheckProbeSummary,
  LivePrecheckResult,
  RouterOsVlanLivePrecheckPhase,
} from "../automacao/routeros-vlan-live-precheck.js";
import type { AlvoDispositivo, ResultadoDoWorker } from "./types.js";

/** Corpo JSON enviado ao worker (`PedidoVlanLivePrecheck`). */
export type PedidoVlanLivePrecheck = {
  device_id: string;
  address: string;
  port: number;
  auth_method: "https_basic";
  secret: { username: string; password: string };
  known_host_fingerprint: string | null;
  phase: RouterOsVlanLivePrecheckPhase;
  params: Record<string, unknown>;
  timeout_ms: number;
};

/** Resposta JSON do worker antes do mapeamento para domínio (`RespostaVlanLivePrecheck`). */
export type RespostaVlanLivePrecheck = {
  ok: boolean;
  codigo: string | null;
  phase: RouterOsVlanLivePrecheckPhase;
  summary: Record<string, unknown>;
  duration_ms: number;
};

export type { LivePrecheckResult };

/**
 * T437 · Canal mTLS v3 para validação e descoberta de dispositivos (probe-v3).
 */

export type MotivoDeCanal =
  | "worker_nao_configurado"
  | "canal_indisponivel"
  | "identidade_recusada"
  | "resposta_invalida"
  | "job_store_unavailable";

export class CanalDoWorkerError extends Error {
  constructor(readonly motivo: MotivoDeCanal) {
    super(motivo);
    this.name = "CanalDoWorkerError";
  }
}

export type ClienteValidacaoWorker = (entrada: {
  claim: string;
  alvo: AlvoDispositivo;
  timeoutMs: number;
  incluirDescoberta?: boolean;
}) => Promise<ResultadoDoWorker>;

type Config = { base: string; cert: Buffer; key: Buffer; ca: Buffer };

function configuracao(env: Partial<Record<string, string>> = process.env): Config {
  const url = env.WORKER_CHECK_URL;
  const dir = env.MTLS_CERT_DIR;
  if (!url || !dir) throw new CanalDoWorkerError("worker_nao_configurado");
  try {
    return {
      base: url.replace(/\/$/, ""),
      cert: readFileSync(join(dir, "app.crt")),
      key: readFileSync(join(dir, "app.key")),
      ca: readFileSync(join(dir, "ca.crt")),
    };
  } catch {
    throw new CanalDoWorkerError("worker_nao_configurado");
  }
}

function montarSegredo(alvo: AlvoDispositivo): Record<string, string> {
  const f = alvo.segredo.fields;
  if (alvo.authMethod === "ssh_key") {
    return { private_key: f.private_key ?? "" };
  }
  if (alvo.authMethod === "api_token") {
    return { token: f.token ?? "" };
  }
  if (alvo.authMethod === "https_basic") {
    return { username: f.username ?? "", password: f.password ?? "" };
  }
  const saida: Record<string, string> = { password: f.password ?? "" };
  if (f.username) saida.username = f.username;
  return saida;
}

export function parseRespostaVlanLivePrecheck(json: Record<string, unknown>): LivePrecheckResult {
  if (typeof json.ok !== "boolean") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const phase = json.phase;
  if (phase !== "pre" && phase !== "post") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  if (json.ok === false) {
    if (typeof json.codigo === "string" && json.codigo.length > 0) {
      return { ok: false, codigo: json.codigo };
    }
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const bruto = json.summary;
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const s = bruto as Record<string, unknown>;
  if (typeof s.bridge !== "string" || typeof s.vlan_id !== "number") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const summary: LivePrecheckProbeSummary = {
    bridge: s.bridge,
    vlan_id: s.vlan_id,
  };
  if (typeof s.bridge_present === "boolean") summary.bridge_present = s.bridge_present;
  if (typeof s.vlan_entry_count === "number") summary.vlan_entry_count = s.vlan_entry_count;
  if (typeof s.host_identity_ok === "boolean") summary.host_identity_ok = s.host_identity_ok;
  return { ok: true, phase, summary };
}

function parseResposta(json: Record<string, unknown>): ResultadoDoWorker {
  if (typeof json.verdict !== "string" || typeof json.duration_ms !== "number") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const desc = json.discovery as Record<string, unknown> | null | undefined;
  return {
    verdict: json.verdict as ResultadoDoWorker["verdict"],
    durationMs: json.duration_ms,
    sanitizedError: typeof json.sanitized_error === "string" ? json.sanitized_error : null,
    observedFingerprint:
      typeof json.observed_fingerprint === "string" ? json.observed_fingerprint : null,
    observedFingerprintKind:
      json.observed_fingerprint_kind === "ssh" || json.observed_fingerprint_kind === "tls"
        ? json.observed_fingerprint_kind
        : null,
    discovery: desc
      ? {
          reportedHostname: typeof desc.reported_hostname === "string" ? desc.reported_hostname : null,
          reportedVendor: typeof desc.reported_vendor === "string" ? desc.reported_vendor : null,
          reportedModel: typeof desc.reported_model === "string" ? desc.reported_model : null,
          osVersion: typeof desc.os_version === "string" ? desc.os_version : null,
          serialNumber: typeof desc.serial_number === "string" ? desc.serial_number : null,
          uptimeSeconds: typeof desc.uptime_seconds === "number" ? desc.uptime_seconds : null,
          interfaceCount: typeof desc.interface_count === "number" ? desc.interface_count : null,
          partial: desc.partial === true,
          rawRedacted: typeof desc.raw_redacted === "string" ? desc.raw_redacted : null,
        }
      : null,
  };
}

function postJsonRaw(
  cfg: Config,
  path: string,
  claim: string,
  corpo: Record<string, unknown>,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  const alvo = new URL(path, cfg.base);
  const payload = JSON.stringify(corpo);

  return new Promise((resolver, recusar) => {
    const req = httpsRequest(
      {
        host: alvo.hostname,
        port: alvo.port || 443,
        path: alvo.pathname,
        method: "POST",
        cert: cfg.cert,
        key: cfg.key,
        ca: cfg.ca,
        rejectUnauthorized: true,
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          "x-service-claim": claim,
        },
        timeout: timeoutMs + 5_000,
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (c: Buffer) => partes.push(c));
        res.on("end", () => {
          if (res.statusCode === 503) {
            recusar(new CanalDoWorkerError("job_store_unavailable"));
            return;
          }
          if (res.statusCode === 401 || res.statusCode === 403) {
            recusar(new CanalDoWorkerError("identidade_recusada"));
            return;
          }
          if (res.statusCode === 409 || res.statusCode === 200) {
            try {
              const json = JSON.parse(Buffer.concat(partes).toString("utf8")) as Record<string, unknown>;
              resolver(json);
            } catch {
              recusar(new CanalDoWorkerError("resposta_invalida"));
            }
            return;
          }
          recusar(new CanalDoWorkerError("resposta_invalida"));
        });
      },
    );
    req.on("timeout", () => req.destroy(new CanalDoWorkerError("canal_indisponivel")));
    req.on("error", (e) =>
      recusar(e instanceof CanalDoWorkerError ? e : new CanalDoWorkerError("canal_indisponivel")),
    );
    req.end(payload);
  });
}

function postJson(
  cfg: Config,
  path: string,
  claim: string,
  corpo: Record<string, unknown>,
  timeoutMs: number,
): Promise<ResultadoDoWorker> {
  return postJsonRaw(cfg, path, claim, corpo, timeoutMs).then(parseResposta);
}

function postJsonVlanLivePrecheck(
  cfg: Config,
  path: string,
  claim: string,
  corpo: Record<string, unknown>,
  timeoutMs: number,
): Promise<LivePrecheckResult> {
  return postJsonRaw(cfg, path, claim, corpo, timeoutMs).then(parseRespostaVlanLivePrecheck);
}

export const clienteValidacaoMtls: ClienteValidacaoWorker = async (entrada) => {
  const cfg = configuracao();
  const corpo = {
    device_id: entrada.alvo.deviceId,
    platform_id: entrada.alvo.platformId,
    address: entrada.alvo.managementAddress,
    port: entrada.alvo.managementPort,
    auth_method: entrada.alvo.authMethod,
    secret: montarSegredo(entrada.alvo),
    fixed_addresses: entrada.alvo.fixedAddresses,
    known_host_fingerprint: entrada.alvo.knownHostFingerprint,
    include_discovery: entrada.incluirDescoberta ?? true,
  };
  return postJson(cfg, "/v3/validations", entrada.claim, corpo, entrada.timeoutMs);
};

export async function clienteVlanLivePrecheckMtls(entrada: {
  claim: string;
  deviceId: string;
  address: string;
  port: number;
  authMethod: "https_basic";
  secret: { username: string; password: string };
  knownHostFingerprint: string | null;
  phase: RouterOsVlanLivePrecheckPhase;
  params: Record<string, unknown>;
  timeoutMs: number;
}): Promise<LivePrecheckResult> {
  const cfg = configuracao();
  const corpo: PedidoVlanLivePrecheck = {
    device_id: entrada.deviceId,
    address: entrada.address,
    port: entrada.port,
    auth_method: entrada.authMethod,
    secret: entrada.secret,
    known_host_fingerprint: entrada.knownHostFingerprint,
    phase: entrada.phase,
    params: entrada.params,
    timeout_ms: entrada.timeoutMs,
  };
  return postJsonVlanLivePrecheck(
    cfg,
    "/v3/routeros/vlan-live-precheck",
    entrada.claim,
    corpo,
    entrada.timeoutMs,
  );
}

export type FatosDoWorker = {
  outcome: "sucesso" | "falha";
  durationMs: number;
  sanitizedError: string | null;
  driver: string | null;
  hostname: string | null;
  fqdn: string | null;
  vendor: string | null;
  model: string | null;
  serialNumber: string | null;
  osVersion: string | null;
  uptimeSeconds: number | null;
  interfaceNames: string[];
};

function textoOuNulo(valor: unknown): string | null {
  return typeof valor === "string" && valor.length > 0 ? valor : null;
}

export function parseFatosNapalm(json: Record<string, unknown>): FatosDoWorker {
  if (json.outcome !== "sucesso" && json.outcome !== "falha") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  if (typeof json.duration_ms !== "number") throw new CanalDoWorkerError("resposta_invalida");
  const nomes = Array.isArray(json.interface_names)
    ? json.interface_names.filter((item): item is string => typeof item === "string")
    : [];
  return {
    outcome: json.outcome,
    durationMs: json.duration_ms,
    sanitizedError: textoOuNulo(json.sanitized_error),
    driver: textoOuNulo(json.driver),
    hostname: textoOuNulo(json.hostname),
    fqdn: textoOuNulo(json.fqdn),
    vendor: textoOuNulo(json.vendor),
    model: textoOuNulo(json.model),
    serialNumber: textoOuNulo(json.serial_number),
    osVersion: textoOuNulo(json.os_version),
    uptimeSeconds: typeof json.uptime_seconds === "number" ? json.uptime_seconds : null,
    interfaceNames: nomes,
  };
}

export type ClienteFatosNapalm = (entrada: {
  claim: string;
  alvo: AlvoDispositivo;
  timeoutMs: number;
}) => Promise<FatosDoWorker>;

export const clienteFatosNapalm: ClienteFatosNapalm = async (entrada) => {
  const cfg = configuracao();
  const json = await postJsonRaw(
    cfg,
    "/v3/napalm-facts",
    entrada.claim,
    corpoColeta(entrada),
    entrada.timeoutMs,
  );
  return parseFatosNapalm(json);
};

export type InterfaceDoWorker = {
  name: string;
  isUp: boolean | null;
  isEnabled: boolean | null;
  description: string | null;
  lastFlapped: number | null;
  speed: number | null;
  mtu: number | null;
  macAddress: string | null;
};

export type InterfacesDoWorker = {
  outcome: "sucesso" | "falha";
  durationMs: number;
  sanitizedError: string | null;
  driver: string | null;
  source: "get_interfaces";
  interfaces: InterfaceDoWorker[];
};

function boolOuNulo(valor: unknown): boolean | null {
  return typeof valor === "boolean" ? valor : null;
}

function numeroOuNulo(valor: unknown): number | null {
  return typeof valor === "number" ? valor : null;
}

export function parseInterfacesNapalm(json: Record<string, unknown>): InterfacesDoWorker {
  if (json.outcome !== "sucesso" && json.outcome !== "falha") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  if (typeof json.duration_ms !== "number" || json.source !== "get_interfaces") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  const lista = Array.isArray(json.interfaces) ? json.interfaces : [];
  const interfaces = lista.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const linha = item as Record<string, unknown>;
    if (typeof linha.name !== "string" || linha.name.length === 0) return [];
    return [{
      name: linha.name,
      isUp: boolOuNulo(linha.is_up),
      isEnabled: boolOuNulo(linha.is_enabled),
      description: typeof linha.description === "string" ? linha.description : null,
      lastFlapped: numeroOuNulo(linha.last_flapped),
      speed: numeroOuNulo(linha.speed),
      mtu: numeroOuNulo(linha.mtu),
      macAddress: textoOuNulo(linha.mac_address),
    }];
  });
  return {
    outcome: json.outcome,
    durationMs: json.duration_ms,
    sanitizedError: textoOuNulo(json.sanitized_error),
    driver: textoOuNulo(json.driver),
    source: "get_interfaces",
    interfaces,
  };
}

function corpoColeta(entrada: { alvo: AlvoDispositivo; timeoutMs: number }) {
  const campos = entrada.alvo.segredo.fields;
  return {
    device_id: entrada.alvo.deviceId,
    platform_id: entrada.alvo.platformId,
    address: entrada.alvo.managementAddress,
    port: entrada.alvo.managementPort,
    auth_method: entrada.alvo.authMethod,
    secret: {
      username: campos.username ?? "",
      password: campos.password ?? "",
      private_key: campos.private_key ?? "",
    },
    known_host_fingerprint: entrada.alvo.knownHostFingerprint,
    timeout_ms: entrada.timeoutMs,
  };
}

export type ClienteInterfacesNapalm = (entrada: {
  claim: string;
  alvo: AlvoDispositivo;
  timeoutMs: number;
}) => Promise<InterfacesDoWorker>;

export const clienteInterfacesNapalm: ClienteInterfacesNapalm = async (entrada) => {
  const cfg = configuracao();
  const json = await postJsonRaw(
    cfg,
    "/v3/napalm-interfaces",
    entrada.claim,
    corpoColeta(entrada),
    entrada.timeoutMs,
  );
  return parseInterfacesNapalm(json);
};

export type OutcomeColeta = "sucesso" | "falha" | "capacidade_nao_suportada";

function outcomeColeta(valor: unknown): OutcomeColeta {
  if (valor === "sucesso" || valor === "falha" || valor === "capacidade_nao_suportada") return valor;
  throw new CanalDoWorkerError("resposta_invalida");
}

export type RotasDoWorker = {
  outcome: OutcomeColeta;
  durationMs: number;
  sanitizedError: string | null;
  driver: string | null;
  source: "get_route_to";
  routes: Record<string, unknown>[];
};

export type VizinhosDoWorker = {
  outcome: OutcomeColeta;
  durationMs: number;
  sanitizedError: string | null;
  driver: string | null;
  source: "get_bgp_neighbors" | "get_lldp_neighbors";
  neighbors: Record<string, unknown>[];
};

function listaDe(valor: unknown): Record<string, unknown>[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
}

export function parseRotasNapalm(json: Record<string, unknown>): RotasDoWorker {
  if (typeof json.duration_ms !== "number" || json.source !== "get_route_to") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  return {
    outcome: outcomeColeta(json.outcome),
    durationMs: json.duration_ms,
    sanitizedError: textoOuNulo(json.sanitized_error),
    driver: textoOuNulo(json.driver),
    source: "get_route_to",
    routes: listaDe(json.routes),
  };
}

export function parseVizinhosNapalm(json: Record<string, unknown>): VizinhosDoWorker {
  if (
    typeof json.duration_ms !== "number"
    || (json.source !== "get_bgp_neighbors" && json.source !== "get_lldp_neighbors")
  ) {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  return {
    outcome: outcomeColeta(json.outcome),
    durationMs: json.duration_ms,
    sanitizedError: textoOuNulo(json.sanitized_error),
    driver: textoOuNulo(json.driver),
    source: json.source,
    neighbors: listaDe(json.neighbors),
  };
}

export type ClienteRotasNapalm = (entrada: {
  claim: string;
  alvo: AlvoDispositivo;
  timeoutMs: number;
  prefixo: string;
}) => Promise<RotasDoWorker>;

export const clienteRotasNapalm: ClienteRotasNapalm = async (entrada) => {
  const cfg = configuracao();
  const json = await postJsonRaw(
    cfg,
    "/v3/napalm-routes",
    entrada.claim,
    { ...corpoColeta(entrada), prefixo: entrada.prefixo },
    entrada.timeoutMs,
  );
  return parseRotasNapalm(json);
};

export type ClienteVizinhosNapalm = (entrada: {
  claim: string;
  alvo: AlvoDispositivo;
  timeoutMs: number;
}) => Promise<VizinhosDoWorker>;

export const clienteVizinhosNapalm: ClienteVizinhosNapalm = async (entrada) => {
  const cfg = configuracao();
  const json = await postJsonRaw(
    cfg,
    "/v3/napalm-neighbors",
    entrada.claim,
    corpoColeta(entrada),
    entrada.timeoutMs,
  );
  return parseVizinhosNapalm(json);
};

export type ItemConjuntoWorker = {
  deviceId: string;
  outcome: OutcomeColeta;
  sanitizedError: string | null;
  source: string;
  driver: string | null;
  routes: Record<string, unknown>[];
  neighbors: Record<string, unknown>[];
  interfaces: InterfaceDoWorker[];
  facts: Omit<FatosDoWorker, "durationMs"> | null;
};

export type ClienteConjuntoNapalm = (entrada: {
  claim: string;
  getter: "facts" | "interfaces" | "routes" | "neighbors";
  prefixo: string;
  alvos: AlvoDispositivo[];
  timeoutMs: number;
}) => Promise<ItemConjuntoWorker[]>;

export const clienteConjuntoNapalm: ClienteConjuntoNapalm = async (entrada) => {
  const cfg = configuracao();
  const porDispositivo = Math.min(entrada.timeoutMs, 8_000);
  const orcamento = porDispositivo * Math.max(entrada.alvos.length, 1);
  const json = await postJsonRaw(
    cfg,
    "/v3/napalm-collection",
    entrada.claim,
    {
      getter: entrada.getter,
      prefixo: entrada.prefixo,
      alvos: entrada.alvos.map((alvo) => corpoColeta({ alvo, timeoutMs: porDispositivo })),
    },
    orcamento,
  );
  if (!Array.isArray(json)) throw new CanalDoWorkerError("resposta_invalida");
  return json.map((item) => {
    if (!item || typeof item !== "object") throw new CanalDoWorkerError("resposta_invalida");
    const linha = item as Record<string, unknown>;
    if (typeof linha.device_id !== "string" || typeof linha.source !== "string") {
      throw new CanalDoWorkerError("resposta_invalida");
    }
    const fatosBrutos = linha.facts && typeof linha.facts === "object"
      ? (linha.facts as Record<string, unknown>)
      : null;
    const interfacesBrutas = Array.isArray(linha.interfaces) ? linha.interfaces : [];
    return {
      deviceId: linha.device_id,
      outcome: outcomeColeta(linha.outcome),
      sanitizedError: textoOuNulo(linha.sanitized_error),
      source: linha.source,
      driver: textoOuNulo(linha.driver),
      routes: listaDe(linha.routes),
      neighbors: listaDe(linha.neighbors),
      interfaces: interfacesBrutas.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const iface = item as Record<string, unknown>;
        if (typeof iface.name !== "string") return [];
        return [{
          name: iface.name,
          isUp: typeof iface.is_up === "boolean" ? iface.is_up : null,
          isEnabled: typeof iface.is_enabled === "boolean" ? iface.is_enabled : null,
          description: typeof iface.description === "string" ? iface.description : null,
          lastFlapped: typeof iface.last_flapped === "number" ? iface.last_flapped : null,
          speed: typeof iface.speed === "number" ? iface.speed : null,
          mtu: typeof iface.mtu === "number" ? iface.mtu : null,
          macAddress: typeof iface.mac_address === "string" ? iface.mac_address : null,
        }];
      }),
      facts: fatosBrutos
        ? {
            outcome: outcomeColeta(linha.outcome) === "capacidade_nao_suportada"
              ? "falha"
              : (linha.outcome === "sucesso" || linha.outcome === "falha" ? linha.outcome : "falha"),
            sanitizedError: textoOuNulo(linha.sanitized_error),
            driver: textoOuNulo(linha.driver),
            hostname: textoOuNulo(fatosBrutos.hostname),
            fqdn: textoOuNulo(fatosBrutos.fqdn),
            vendor: textoOuNulo(fatosBrutos.vendor),
            model: textoOuNulo(fatosBrutos.model),
            serialNumber: textoOuNulo(fatosBrutos.serial_number),
            osVersion: textoOuNulo(fatosBrutos.os_version),
            uptimeSeconds: typeof fatosBrutos.uptime_seconds === "number" ? fatosBrutos.uptime_seconds : null,
            interfaceNames: Array.isArray(fatosBrutos.interface_names)
              ? fatosBrutos.interface_names.filter((n): n is string => typeof n === "string")
              : [],
          }
        : null,
    };
  });
};

/** Resposta de POST /v3/batfish-analyze (pybatfish efêmero). */
export type ResultadoBatfishWorker = {
  outcome: "sucesso" | "falha" | "limitacao" | "motor_ausente";
  limitations: string;
  summary: string;
};

export type ClienteBatfishAnalyze = (entrada: {
  claim: string;
  caseKind: "reachability" | "rota" | "interface_critica";
  params: { src?: string; dst?: string; interface?: string };
  configTexts: Record<string, string>;
  host?: string;
  timeoutMs: number;
}) => Promise<ResultadoBatfishWorker>;

export function parseBatfishAnalyze(json: Record<string, unknown>): ResultadoBatfishWorker {
  const outcomes = new Set(["sucesso", "falha", "limitacao", "motor_ausente"]);
  if (typeof json.outcome !== "string" || !outcomes.has(json.outcome)) {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  if (typeof json.limitations !== "string" || typeof json.summary !== "string") {
    throw new CanalDoWorkerError("resposta_invalida");
  }
  return {
    outcome: json.outcome as ResultadoBatfishWorker["outcome"],
    limitations: json.limitations.slice(0, 2000),
    summary: json.summary.slice(0, 500),
  };
}

/** Canal mTLS v3 — análise Batfish; configs só no corpo (ADR-0010). */
export const clienteBatfishAnalyze: ClienteBatfishAnalyze = async (entrada) => {
  const cfg = configuracao();
  const json = await postJsonRaw(
    cfg,
    "/v3/batfish-analyze",
    entrada.claim,
    {
      case_kind: entrada.caseKind,
      params: entrada.params,
      config_texts: entrada.configTexts,
      ...(entrada.host ? { host: entrada.host } : {}),
    },
    entrada.timeoutMs,
  );
  return parseBatfishAnalyze(json);
};
