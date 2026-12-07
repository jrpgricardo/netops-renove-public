import type postgres from "postgres";
import { decide } from "@/lib/rbac/engine.js";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import type { Principal } from "@/lib/rbac/engine.js";
import { buscarDispositivo } from "./registry.js";

/**
 * T440–T442 · Descoberta pós-validação, divergências e adoção explícita (FR-019–FR-022).
 */

export type ResultadoDescoberta = {
  id: string;
  validationAttemptId: string;
  collectedAt: Date;
  reportedHostname: string | null;
  reportedVendor: string | null;
  reportedModel: string | null;
  osVersion: string | null;
  serialNumber: string | null;
  uptimeSeconds: number | null;
  interfaceCount: number | null;
  partial: boolean;
};

export type CampoComparacao = {
  campo: string;
  rotulo: string;
  declarado: string | null;
  descoberto: string | null;
  indisponivel: boolean;
  divergente: boolean;
  adotavel: boolean;
};

export type VisaoDescoberta = {
  deviceId: string;
  discovery: ResultadoDescoberta | null;
  campos: CampoComparacao[];
  temDivergencia: boolean;
  limitacaoColeta: string | null;
};

export type SaidaBrutaDescoberta = {
  discoveryResultId: string;
  contentRedacted: string;
  retentionUntil: Date;
};

export class AdocaoDescobertaError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "AdocaoDescobertaError";
  }
}

const CAMPOS_ADOTAVEIS = new Set(["name", "vendorId", "platformId"]);

function normalizar(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  const t = valor.trim();
  return t.length ? t.toLowerCase() : null;
}

function diverge(declarado: string | null, descoberto: string | null): boolean {
  const d = normalizar(declarado);
  const o = normalizar(descoberto);
  if (d === null && o === null) return false;
  if (d === null || o === null) return o !== null;
  return d !== o;
}

function mapearDescoberta(l: Record<string, unknown>): ResultadoDescoberta {
  return {
    id: String(l.id),
    validationAttemptId: String(l.validation_attempt_id),
    collectedAt: l.collected_at as Date,
    reportedHostname: (l.reported_hostname as string | null) ?? null,
    reportedVendor: (l.reported_vendor as string | null) ?? null,
    reportedModel: (l.reported_model as string | null) ?? null,
    osVersion: (l.os_version as string | null) ?? null,
    serialNumber: (l.serial_number as string | null) ?? null,
    uptimeSeconds:
      l.uptime_seconds === null || l.uptime_seconds === undefined
        ? null
        : Number(l.uptime_seconds),
    interfaceCount:
      l.interface_count === null || l.interface_count === undefined
        ? null
        : Number(l.interface_count),
    partial: Boolean(l.partial),
  };
}

export async function buscarUltimaDescoberta(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<ResultadoDescoberta | null> {
  const [linha] = await tx<Record<string, unknown>[]>`
    select * from discovery_result
     where device_id = ${deviceId}
     order by collected_at desc
     limit 1`;
  return linha ? mapearDescoberta(linha) : null;
}

function formatarUptime(segundos: number | null): string | null {
  if (segundos === null) return null;
  const dias = Math.floor(segundos / 86_400);
  const horas = Math.floor((segundos % 86_400) / 3600);
  return `${dias}d ${horas}h`;
}

export function montarComparacaoDescoberta(
  dispositivo: {
    id: string;
    name: string;
    vendorId: string;
    platformId: string;
  },
  descoberta: ResultadoDescoberta | null,
): VisaoDescoberta {
  if (!descoberta) {
    return {
      deviceId: dispositivo.id,
      discovery: null,
      campos: [],
      temDivergencia: false,
      limitacaoColeta: "Nenhuma descoberta registrada — valide o dispositivo primeiro.",
    };
  }

  const indisponivel = (valor: string | number | null) =>
    descoberta.partial && (valor === null || valor === undefined);

  const campos: CampoComparacao[] = [
    {
      campo: "name",
      rotulo: "Nome / hostname",
      declarado: dispositivo.name,
      descoberto: descoberta.reportedHostname,
      indisponivel: indisponivel(descoberta.reportedHostname),
      divergente: diverge(dispositivo.name, descoberta.reportedHostname),
      adotavel: true,
    },
    {
      campo: "vendorId",
      rotulo: "Fabricante",
      declarado: dispositivo.vendorId,
      descoberto: descoberta.reportedVendor,
      indisponivel: indisponivel(descoberta.reportedVendor),
      divergente: diverge(dispositivo.vendorId, descoberta.reportedVendor),
      adotavel: true,
    },
    {
      campo: "platformId",
      rotulo: "Plataforma / modelo",
      declarado: dispositivo.platformId,
      descoberto: descoberta.reportedModel,
      indisponivel: indisponivel(descoberta.reportedModel),
      divergente: diverge(dispositivo.platformId, descoberta.reportedModel),
      adotavel: Boolean(descoberta.reportedModel),
    },
    {
      campo: "osVersion",
      rotulo: "Versão do SO",
      declarado: null,
      descoberto: descoberta.osVersion,
      indisponivel: indisponivel(descoberta.osVersion),
      divergente: false,
      adotavel: false,
    },
    {
      campo: "serialNumber",
      rotulo: "Número de série",
      declarado: null,
      descoberto: descoberta.serialNumber,
      indisponivel: indisponivel(descoberta.serialNumber),
      divergente: false,
      adotavel: false,
    },
    {
      campo: "uptimeSeconds",
      rotulo: "Tempo de atividade",
      declarado: null,
      descoberto: formatarUptime(descoberta.uptimeSeconds),
      indisponivel: indisponivel(descoberta.uptimeSeconds),
      divergente: false,
      adotavel: false,
    },
    {
      campo: "interfaceCount",
      rotulo: "Quantidade de interfaces",
      declarado: null,
      descoberto:
        descoberta.interfaceCount === null ? null : String(descoberta.interfaceCount),
      indisponivel: indisponivel(descoberta.interfaceCount),
      divergente: false,
      adotavel: false,
    },
  ];

  const temDivergencia = campos.some((c) => c.divergente);
  const limitacaoColeta = descoberta.partial
    ? "Coleta parcial ou não suportada para esta combinação de fornecedor e versão. O veredito de conectividade permanece válido."
    : null;

  return {
    deviceId: dispositivo.id,
    discovery: descoberta,
    campos,
    temDivergencia,
    limitacaoColeta,
  };
}

export async function obterVisaoDescoberta(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<VisaoDescoberta | null> {
  const dispositivo = await buscarDispositivo(tx, deviceId);
  if (!dispositivo) return null;
  const descoberta = await buscarUltimaDescoberta(tx, deviceId);
  return montarComparacaoDescoberta(dispositivo, descoberta);
}

export async function buscarSaidaBrutaDescoberta(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<SaidaBrutaDescoberta | null> {
  const descoberta = await buscarUltimaDescoberta(tx, deviceId);
  if (!descoberta) return null;

  const [linha] = await tx<{
    discovery_result_id: string;
    content_redacted: string;
    retention_until: Date;
  }[]>`
    select discovery_result_id, content_redacted, retention_until
      from discovery_raw
     where discovery_result_id = ${descoberta.id}
       and retention_until > now()
     order by created_at desc
     limit 1`;
  if (!linha) return null;

  return {
    discoveryResultId: linha.discovery_result_id,
    contentRedacted: linha.content_redacted,
    retentionUntil: linha.retention_until,
  };
}

async function assertPlataformaValida(
  tx: postgres.TransactionSql,
  vendorId: string,
  platformId: string,
): Promise<void> {
  const [p] = await tx<{ id: string }[]>`
    select id from platform where id = ${platformId} and vendor_id = ${vendorId}`;
  if (!p) throw new AdocaoDescobertaError("plataforma_invalida");
}

export async function adotarCampoDescoberto(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  principal: Principal,
  correlationId: string,
  deviceId: string,
  campo: string,
): Promise<VisaoDescoberta> {
  if (!decide(principal, "device.update").allowed) {
    await recordAudit(tx, escopo, {
      action: "device.adopt",
      outcome: "negado",
      actorId: atorId,
      targetType: "device",
      targetId: deviceId,
      params: { device_id: deviceId, field: campo, reason: "sem_permissao" },
      correlationId,
    });
    throw new AdocaoDescobertaError("sem_permissao");
  }

  if (!CAMPOS_ADOTAVEIS.has(campo)) {
    throw new AdocaoDescobertaError("campo_nao_adotavel");
  }

  const dispositivo = await buscarDispositivo(tx, deviceId);
  if (!dispositivo) throw new AdocaoDescobertaError("dispositivo_inexistente");

  const descoberta = await buscarUltimaDescoberta(tx, deviceId);
  if (!descoberta) throw new AdocaoDescobertaError("descoberta_inexistente");

  const comparacao = montarComparacaoDescoberta(dispositivo, descoberta);
  const alvo = comparacao.campos.find((c) => c.campo === campo);
  if (!alvo?.divergente || !alvo.descoberto) {
    throw new AdocaoDescobertaError("sem_divergencia");
  }

  const anterior =
    campo === "name"
      ? dispositivo.name
      : campo === "vendorId"
        ? dispositivo.vendorId
        : dispositivo.platformId;
  const novo = alvo.descoberto;

  if (campo === "vendorId") {
    await tx`
      update device set vendor_id = ${novo}, updated_at = now()
       where id = ${deviceId} and archived_at is null`;
  } else if (campo === "name") {
    await tx`
      update device set name = ${novo}, updated_at = now()
       where id = ${deviceId} and archived_at is null`;
  } else {
    await assertPlataformaValida(tx, dispositivo.vendorId, novo);
    await tx`
      update device set platform_id = ${novo}, updated_at = now()
       where id = ${deviceId} and archived_at is null`;
  }

  await recordAudit(tx, escopo, {
    action: "device.adopt",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      field: campo,
      from: anterior,
      to: novo,
    },
    correlationId,
  });

  const atualizado = await buscarDispositivo(tx, deviceId);
  return montarComparacaoDescoberta(atualizado!, descoberta);
}
