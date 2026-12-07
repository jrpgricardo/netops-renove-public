import type postgres from "postgres";
import { DomainError } from "@/lib/api/session.js";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import {
  executarMotorBatfishAsync,
  LIMITACAO_MOTOR_AUSENTE,
  type CaseParamsBatfish,
} from "@/lib/ops/batfish-motor.js";

/** Limites do mapa hostname→config (jsonb efêmero). Exceder → 413, não clip. */
export const BATFISH_CONFIG_MAX_HOSTS = 64;
export const BATFISH_CONFIG_MAX_CHARS = 200_000;

export type CasoBatfish = "reachability" | "rota" | "interface_critica";
export type OutcomeBatfish = "motor_ausente" | "limitacao" | "falha" | "sucesso";
export type { CaseParamsBatfish };
export { LIMITACAO_MOTOR_AUSENTE };
export type WorkspaceBatfish = {
  id: string;
  label: string;
  site: string | null;
  blockOnCritical: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type SnapshotBatfish = {
  id: string;
  workspaceId: string;
  label: string;
  deviceIds: string[];
  sourceNote: string | null;
  createdBy: string;
  createdAt: string;
};

export type ValidacaoBatfish = {
  id: string;
  workspaceId: string;
  snapshotId: string;
  caseKind: CasoBatfish;
  outcome: OutcomeBatfish;
  limitations: string;
  summary: string;
  caseParams: CaseParamsBatfish;
  /** B-046 · plano associado; nulo = validação só no workspace. */
  planId: string | null;
  createdBy: string;
  createdAt: string;
};

type LinhaWs = {
  id: string;
  label: string;
  site: string | null;
  block_on_critical: boolean;
  created_by: string;
  created_at: Date;
  updated_at: Date;
};

type LinhaSnap = {
  id: string;
  workspace_id: string;
  label: string;
  device_ids: unknown;
  source_note: string | null;
  created_by: string;
  created_at: Date;
};

type LinhaVal = {
  id: string;
  workspace_id: string;
  snapshot_id: string;
  case_kind: CasoBatfish;
  outcome: OutcomeBatfish;
  limitations: string;
  summary: string;
  case_params: unknown;
  plan_id: string | null;
  created_by: string;
  created_at: Date;
};

function paramsDe(json: unknown): CaseParamsBatfish {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const o = json as Record<string, unknown>;
  const out: CaseParamsBatfish = {};
  if (typeof o.src === "string") out.src = o.src.slice(0, 120);
  if (typeof o.dst === "string") out.dst = o.dst.slice(0, 120);
  if (typeof o.interface === "string") out.interface = o.interface.slice(0, 120);
  return out;
}

/** Hostname→config do snapshot; valores não vão para log/auditoria. */
function textosConfigDe(json: unknown): Record<string, string> | undefined {
  if (!json || typeof json !== "object" || Array.isArray(json)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
    if (typeof k === "string" && typeof v === "string" && k.trim() && v.trim()) {
      out[k.trim().slice(0, 120)] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function idsDe(json: unknown): string[] {
  if (!Array.isArray(json)) return [];
  return json.filter((x): x is string => typeof x === "string").slice(0, 64);
}

function mapWs(l: LinhaWs): WorkspaceBatfish {
  return {
    id: l.id,
    label: l.label,
    site: l.site,
    blockOnCritical: l.block_on_critical,
    createdBy: l.created_by,
    createdAt: l.created_at.toISOString(),
    updatedAt: l.updated_at.toISOString(),
  };
}

function mapSnap(l: LinhaSnap): SnapshotBatfish {
  return {
    id: l.id,
    workspaceId: l.workspace_id,
    label: l.label,
    deviceIds: idsDe(l.device_ids),
    sourceNote: l.source_note,
    createdBy: l.created_by,
    createdAt: l.created_at.toISOString(),
  };
}

function mapVal(l: LinhaVal): ValidacaoBatfish {
  return {
    id: l.id,
    workspaceId: l.workspace_id,
    snapshotId: l.snapshot_id,
    caseKind: l.case_kind,
    outcome: l.outcome,
    limitations: l.limitations,
    summary: l.summary,
    caseParams: paramsDe(l.case_params),
    planId: l.plan_id ?? null,
    createdBy: l.created_by,
    createdAt: l.created_at.toISOString(),
  };
}

export async function listarWorkspaces(
  tx: postgres.TransactionSql,
  limite = 50,
): Promise<WorkspaceBatfish[]> {
  const linhas = await tx<LinhaWs[]>`
    select * from batfish_workspace
     order by updated_at desc
     limit ${Math.min(Math.max(limite, 1), 100)}`;
  return linhas.map(mapWs);
}

export async function criarWorkspace(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: { label: string; site?: string | null; blockOnCritical?: boolean },
): Promise<WorkspaceBatfish> {
  const [linha] = await tx<LinhaWs[]>`
    insert into batfish_workspace (
      org_id, environment_id, label, site, block_on_critical, created_by
    ) values (
      ${escopo.orgId}, ${escopo.environmentId},
      ${entrada.label.slice(0, 120)}, ${entrada.site ?? null},
      ${entrada.blockOnCritical ?? false}, ${atorId}
    )
    returning *`;
  await recordAudit(tx, escopo, {
    action: "batfish.snapshot.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "batfish_workspace",
    targetId: linha!.id,
    params: {
      workspace_id: linha!.id,
      label: entrada.label.slice(0, 120),
      site: entrada.site ?? null,
    },
    correlationId,
  });
  return mapWs(linha!);
}

/**
 * Valida e normaliza configTexts. Exceder host ou tamanho → DomainError 413
 * (nunca clip silencioso — Devin: snapshot não pode “perder” config e 201).
 */
export function normalizarConfigTexts(
  bruto: Record<string, string> | undefined,
): Record<string, string> {
  if (!bruto) return {};
  const candidatos: [string, string][] = [];
  for (const [k, v] of Object.entries(bruto)) {
    if (typeof k !== "string" || typeof v !== "string") continue;
    const nome = k.trim().slice(0, 120);
    if (!nome || !v.trim()) continue;
    if (v.length > BATFISH_CONFIG_MAX_CHARS) {
      throw new DomainError(413, "config_texts_excede_limite");
    }
    candidatos.push([nome, v]);
  }
  if (candidatos.length > BATFISH_CONFIG_MAX_HOSTS) {
    throw new DomainError(413, "config_texts_excede_limite");
  }
  return Object.fromEntries(candidatos);
}

export async function criarSnapshot(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: {
    workspaceId: string;
    label: string;
    deviceIds?: string[];
    sourceNote?: string | null;
    /** Hostname→config para pybatfish; efêmero (retenção limpa). */
    configTexts?: Record<string, string>;
  },
): Promise<SnapshotBatfish> {
  const ids = (entrada.deviceIds ?? []).filter((x) => typeof x === "string").slice(0, 64);
  const configs = normalizarConfigTexts(entrada.configTexts);
  const [linha] = await tx<LinhaSnap[]>`
    insert into batfish_snapshot (
      org_id, environment_id, workspace_id, label, device_ids, source_note,
      config_texts, created_by
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${entrada.workspaceId},
      ${entrada.label.slice(0, 120)}, ${tx.json(ids)},
      ${entrada.sourceNote ? entrada.sourceNote.slice(0, 500) : null},
      ${tx.json(configs)}, ${atorId}
    )
    returning *`;
  await tx`
    update batfish_workspace
       set updated_at = now()
     where id = ${entrada.workspaceId}`;
  await recordAudit(tx, escopo, {
    action: "batfish.snapshot.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "batfish_snapshot",
    targetId: linha!.id,
    params: {
      workspace_id: entrada.workspaceId,
      snapshot_id: linha!.id,
      label: entrada.label.slice(0, 120),
      device_count: ids.length,
      // Contagem só — nunca o texto das configs.
      config_host_count: Object.keys(configs).length,
    },
    correlationId,
  });
  return mapSnap(linha!);
}

export async function listarSnapshots(
  tx: postgres.TransactionSql,
  workspaceId: string,
  limite = 20,
): Promise<SnapshotBatfish[]> {
  const linhas = await tx<LinhaSnap[]>`
    select * from batfish_snapshot
     where workspace_id = ${workspaceId}
     order by created_at desc
     limit ${Math.min(Math.max(limite, 1), 50)}`;
  return linhas.map(mapSnap);
}

/**
 * Motor ausente → `motor_ausente` (nunca inventa sucesso).
 * `lab_fixture` → só testes; `real` → sonda Batfish allinone (sem inventar sucesso).
 */
export async function solicitarValidacao(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: {
    workspaceId: string;
    snapshotId: string;
    caseKind: CasoBatfish;
    caseParams?: CaseParamsBatfish;
    /** B-046 · associa ao plano quando informado e existente no escopo. */
    planId?: string | null;
    /**
     * Claim mTLS para POST /v3/batfish-analyze. Sem claim o motor real
     * fica em limitacao/ponte ausente (não inventa sucesso).
     */
    claim?: string | null;
  },
): Promise<ValidacaoBatfish> {
  const [snap] = await tx<{ id: string; workspace_id: string; config_texts: unknown }[]>`
    select id, workspace_id, config_texts from batfish_snapshot
     where id = ${entrada.snapshotId} and workspace_id = ${entrada.workspaceId}`;
  if (!snap) {
    throw new Error("snapshot_nao_encontrado");
  }
  let planId: string | null = null;
  if (entrada.planId) {
    const [plano] = await tx<{ id: string }[]>`
      select id from automation_plan where id = ${entrada.planId}`;
    if (!plano) {
      throw new Error("plano_nao_encontrado");
    }
    planId = plano.id;
  }
  const params = paramsDe(entrada.caseParams ?? {});
  // config_texts fica só no motor/worker — não entra em auditoria nem resposta.
  const configTexts = textosConfigDe(snap.config_texts);
  const motor = await executarMotorBatfishAsync(
    entrada.caseKind,
    params,
    configTexts,
    { claim: entrada.claim ?? null },
  );
  const [linha] = await tx<LinhaVal[]>`
    insert into batfish_validation (
      org_id, environment_id, workspace_id, snapshot_id,
      case_kind, outcome, limitations, summary, case_params, plan_id, created_by
    ) values (
      ${escopo.orgId}, ${escopo.environmentId},
      ${entrada.workspaceId}, ${entrada.snapshotId},
      ${entrada.caseKind}, ${motor.outcome},
      ${motor.limitations.slice(0, 2000)}, ${motor.summary.slice(0, 500)},
      ${tx.json(params)}, ${planId}, ${atorId}
    )
    returning *`;
  await recordAudit(tx, escopo, {
    action: "batfish.validate",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "batfish_validation",
    targetId: linha!.id,
    params: {
      workspace_id: entrada.workspaceId,
      snapshot_id: entrada.snapshotId,
      case_kind: entrada.caseKind,
      validation_outcome: motor.outcome,
      has_src: Boolean(params.src),
      has_dst: Boolean(params.dst),
      has_interface: Boolean(params.interface),
      ...(planId ? { plan_id: planId } : {}),
    },
    correlationId,
  });
  return mapVal(linha!);
}

export async function listarValidacoes(
  tx: postgres.TransactionSql,
  workspaceId: string,
  limite = 30,
): Promise<ValidacaoBatfish[]> {
  const linhas = await tx<LinhaVal[]>`
    select * from batfish_validation
     where workspace_id = ${workspaceId}
     order by created_at desc
     limit ${Math.min(Math.max(limite, 1), 100)}`;
  return linhas.map(mapVal);
}

/** B-046 · validações amarradas a um plano (RLS do escopo). */
export async function listarValidacoesPorPlano(
  tx: postgres.TransactionSql,
  planId: string,
  limite = 20,
): Promise<ValidacaoBatfish[]> {
  const linhas = await tx<LinhaVal[]>`
    select * from batfish_validation
     where plan_id = ${planId}
     order by created_at desc
     limit ${Math.min(Math.max(limite, 1), 100)}`;
  return linhas.map(mapVal);
}

/** Gate só bloqueia quando há falha crítica real; motor ausente = indisponível. */
export function estadoGate(
  blockOnCritical: boolean,
  ultima: ValidacaoBatfish | null,
): "inativo" | "indisponivel" | "bloqueado" | "liberado" {
  if (!blockOnCritical) return "inativo";
  if (!ultima || ultima.outcome === "motor_ausente" || ultima.outcome === "limitacao") {
    return "indisponivel";
  }
  if (ultima.outcome === "falha") return "bloqueado";
  return "liberado";
}
