import type postgres from "postgres";
import type { Role } from "@netops/contracts";
import { recordAudit } from "../audit/writer.js";
import { DomainError } from "../api/session.js";
import type { Scope } from "../scope/context.js";
import type { AutomationPlan, PlanConflict, PlanStatus } from "./types.js";
import { buildPreview, generatePlan, hashPreview } from "./pipeline.js";
import { exigeSegregacaoPessoas, resolverSodPolicy } from "./sod-policy.js";

/**
 * B-024 — Verifica se o preview_hash persistido ainda corresponde ao hash
 * gerado pelo algoritmo canônico. Falha fechada: se divergir, o plano está
 * inconsistente e qualquer transição é recusada.
 */
function assertPreviewHash(plan: { plan_structured: AutomationPlan["plan_structured"]; preview_hash: string }) {
  const current = hashPreview(buildPreview(plan.plan_structured));
  if (current !== plan.preview_hash) {
    throw new DomainError(409, "preview_hash_divergente");
  }
}

type Row = Omit<AutomationPlan, "conflicts"> & {
  conflicts: PlanConflict[];
  awareness_confirmed_at?: Date | null;
};

/** Colunas sem alias — INSERT/UPDATE … RETURNING não tem `FROM … p`. */
const returningColumns = `
  id, status, intent_text, plan_structured, impact_summary,
  conflict_count, has_blocking_conflicts, created_by, approved_by, sod_policy,
  preview_hash, awareness_confirmed_at, expires_at, created_at, updated_at`;

const selectColumns = `
  p.id, p.status, p.intent_text, p.plan_structured, p.impact_summary,
  p.conflict_count, p.has_blocking_conflicts, p.created_by, p.approved_by, p.sod_policy,
  p.preview_hash, p.awareness_confirmed_at, p.expires_at, p.created_at, p.updated_at`;

async function load(tx: postgres.TransactionSql, id: string): Promise<Row | null> {
  const [plan] = await tx<Row[]>`
    select ${tx.unsafe(selectColumns)}
      from automation_plan p where p.id = ${id}`;
  if (!plan) return null;
  const conflicts = await tx<PlanConflict[]>`
    select id, device_id, description, severity, detected_at
      from automation_plan_conflict where plan_id = ${id}
     order by detected_at, id`;
  return { ...plan, conflicts };
}

export async function getPlan(tx: postgres.TransactionSql, id: string): Promise<AutomationPlan | null> {
  return load(tx, id);
}

/**
 * B-027 · Leitor não recebe `intent_text` na resposta de leitura.
 */
export function toPlanResponse(
  plan: AutomationPlan,
  role: Role,
): AutomationPlan | Omit<AutomationPlan, "intent_text"> {
  if (role === "leitor") {
    const { intent_text: _omit, ...rest } = plan;
    void _omit;
    return rest;
  }
  return plan;
}

export async function listPlans(
  tx: postgres.TransactionSql,
  status: PlanStatus | null,
  page: number,
): Promise<{ items: AutomationPlan[]; total: number }> {
  const offset = (page - 1) * 50;
  const rows = status
    ? await tx<Row[]>`select ${tx.unsafe(selectColumns)} from automation_plan p where p.status = ${status} order by p.created_at desc limit 50 offset ${offset}`
    : await tx<Row[]>`select ${tx.unsafe(selectColumns)} from automation_plan p order by p.created_at desc limit 50 offset ${offset}`;
  const [count] = status
    ? await tx<{ total: number }[]>`select count(*)::int as total from automation_plan where status = ${status}`
    : await tx<{ total: number }[]>`select count(*)::int as total from automation_plan`;
  const items = await Promise.all(rows.map(async (row) => ({ ...row, conflicts: await tx<PlanConflict[]>`select id, device_id, description, severity, detected_at from automation_plan_conflict where plan_id = ${row.id} order by detected_at, id` })));
  return { items, total: count?.total ?? 0 };
}

export async function createPlan(
  tx: postgres.TransactionSql,
  scope: Scope,
  actorId: string,
  intent: string,
  deviceId: string,
  correlationId: string,
): Promise<AutomationPlan> {
  const result = await generatePlan(tx, deviceId, intent);
  if (!result) throw new DomainError(404, "dispositivo_nao_encontrado");
  const status: PlanStatus = result.conflicts.some((c) => c.severity === "error")
    ? "requer_revisao"
    : "rascunho";
  // ADR-0039 C — server-set; cliente nunca envia sod_policy.
  const sodPolicy = await resolverSodPolicy(tx, deviceId, result.plan);
  const [inserted] = await tx<Row[]>`
    insert into automation_plan
      (org_id, environment_id, created_by, status, intent_text, plan_structured,
       impact_summary, conflict_count, has_blocking_conflicts, preview_hash, sod_policy)
    values
      (${scope.orgId}, ${scope.environmentId}, ${actorId}, ${status}, ${intent},
       ${tx.json(result.plan)}, ${tx.json(result.impact as unknown as postgres.JSONValue)}, ${result.conflicts.length},
       ${result.conflicts.some((c) => c.severity === "error")}, ${result.previewHash}, ${sodPolicy})
    returning ${tx.unsafe(returningColumns)}`;
  if (!inserted) throw new Error("plano não persistido");
  for (const conflict of result.conflicts) {
    await tx`
      insert into automation_plan_conflict
        (plan_id, org_id, environment_id, device_id, description, severity)
      values (${inserted.id}, ${scope.orgId}, ${scope.environmentId},
              ${conflict.device_id}, ${conflict.description}, ${conflict.severity})`;
    await recordAudit(tx, scope, {
      action: "automation.plan.conflict_detected",
      outcome: "sucesso",
      actorId,
      targetType: "automation_plan",
      targetId: inserted.id,
      params: {
        plan_id: inserted.id,
        severity: conflict.severity,
        conflict_count: result.conflicts.length,
        // Código canônico (RouterOS VLAN / matching) — fail-closed via ALLOWED_FIELDS.
        ...(conflict.codigo ? { reason: conflict.codigo } : {}),
      },
      correlationId,
    });
  }
  await recordAudit(tx, scope, {
    action: "automation.plan.created",
    outcome: "sucesso",
    actorId,
    targetType: "automation_plan",
    targetId: inserted.id,
    params: {
      plan_id: inserted.id,
      device_id: deviceId,
      status,
      preview_hash: result.previewHash,
      sod_policy: sodPolicy,
    },
    correlationId,
  });
  if (status === "requer_revisao") {
    await recordAudit(tx, scope, {
      action: "automation.plan.requires_review",
      outcome: "sucesso",
      actorId,
      targetType: "automation_plan",
      targetId: inserted.id,
      params: { plan_id: inserted.id, error_count: result.conflicts.filter((c) => c.severity === "error").length },
      correlationId,
    });
  }
  return { ...inserted, conflicts: result.conflicts };
}

async function transition(
  tx: postgres.TransactionSql,
  scope: Scope,
  actorId: string,
  id: string,
  from: PlanStatus[],
  to: PlanStatus,
  action: string,
  params: Record<string, unknown>,
  correlationId: string,
  extra = "",
): Promise<AutomationPlan> {
  const [updated] = await tx<Row[]>`
    update automation_plan
       set status = ${to}, updated_at = now() ${tx.unsafe(extra)}
     where id = ${id} and status = any(${from})
     returning ${tx.unsafe(returningColumns)}`;
  if (!updated) throw new DomainError(409, "invalid_state_transition");
  await recordAudit(tx, scope, {
    action,
    outcome: "sucesso",
    actorId,
    targetType: "automation_plan",
    targetId: id,
    params: { plan_id: id, ...params },
    correlationId,
  });
  const conflicts = await tx<PlanConflict[]>`select id, device_id, description, severity, detected_at from automation_plan_conflict where plan_id = ${id} order by detected_at, id`;
  return { ...updated, conflicts };
}

export async function confirmAwareness(tx: postgres.TransactionSql, scope: Scope, actorId: string, id: string, correlationId: string) {
  const plan = await load(tx, id);
  if (!plan || plan.created_by !== actorId) throw new DomainError(403, "acesso_negado");
  if (plan.status !== "rascunho" || !plan.conflicts.some((c) => c.severity === "warning") || plan.conflicts.some((c) => c.severity === "error")) {
    throw new DomainError(409, "invalid_state_transition");
  }
  return transition(tx, scope, actorId, id, ["rascunho"], "rascunho", "automation.plan.awareness_confirmed", { warning_count: plan.conflicts.filter((c) => c.severity === "warning").length }, correlationId, ", awareness_confirmed_at = now()");
}

export async function submitPlan(tx: postgres.TransactionSql, scope: Scope, actorId: string, id: string, correlationId: string) {
  const plan = await load(tx, id);
  if (!plan || plan.created_by !== actorId) throw new DomainError(403, "acesso_negado");
  if (plan.has_blocking_conflicts) throw new DomainError(409, "conflito_imperativo_pendente");
  if (plan.status !== "rascunho" || (plan.conflicts.some((c) => c.severity === "warning") && !plan.awareness_confirmed_at)) {
    throw new DomainError(409, "invalid_state_transition");
  }
  // B-024: verificar integridade do preview antes de qualquer transição de estado.
  assertPreviewHash(plan);
  return transition(tx, scope, actorId, id, ["rascunho"], "aguardando_aprovacao", "automation.plan.submitted", { status: "aguardando_aprovacao", expires_at: "now+48h", preview_hash: plan.preview_hash }, correlationId, ", expires_at = now() + interval '48 hours'");
}

export async function approvePlan(tx: postgres.TransactionSql, scope: Scope, actorId: string, id: string, justificativa: string, correlationId: string) {
  const plan = await load(tx, id);
  if (!plan) throw new DomainError(404, "plano_nao_encontrado");
  // ADR-0039 C: SoD de pessoas só sob strict; lab_rbac permite mesmo ator (RBAC na rota).
  if (exigeSegregacaoPessoas(plan.sod_policy) && plan.created_by === actorId) {
    await recordAudit(tx, scope, {
      action: "automation.plan.auto_approve_denied",
      outcome: "negado",
      actorId,
      targetType: "automation_plan",
      targetId: id,
      params: { plan_id: id, reason: "solicitante_e_aprovador", sod_policy: plan.sod_policy },
      correlationId,
    });
    return { denied: true as const };
  }
  if (plan.expires_at && plan.expires_at <= new Date()) throw new DomainError(409, "plano_expirado");
  if (plan.has_blocking_conflicts) throw new DomainError(409, "conflito_imperativo_pendente");
  // B-024: verificar integridade do preview antes de aprovar.
  assertPreviewHash(plan);
  const [updated] = await tx<Row[]>`
    update automation_plan
       set status = 'aprovado', approved_by = ${actorId}, updated_at = now()
     where id = ${id} and status = 'aguardando_aprovacao'
     returning ${tx.unsafe(returningColumns)}`;
  if (!updated) throw new DomainError(409, "invalid_state_transition");
  await recordAudit(tx, scope, {
    action: "automation.plan.approved",
    outcome: "sucesso",
    actorId,
    targetType: "automation_plan",
    targetId: id,
    params: {
      plan_id: id,
      approved_by: actorId,
      preview_hash: plan.preview_hash,
      justificativa,
      sod_policy: plan.sod_policy,
    },
    correlationId,
  });
  const conflicts = await tx<PlanConflict[]>`select id, device_id, description, severity, detected_at from automation_plan_conflict where plan_id = ${id} order by detected_at, id`;
  return { denied: false as const, plan: { ...updated, conflicts } };
}

export async function rejectPlan(tx: postgres.TransactionSql, scope: Scope, actorId: string, id: string, justificativa: string, correlationId: string) {
  const plan = await load(tx, id);
  if (!plan) throw new DomainError(404, "plano_nao_encontrado");
  // B-023 + ADR-0039 C: simetria com approvePlan — SoD só sob strict.
  if (exigeSegregacaoPessoas(plan.sod_policy) && plan.created_by === actorId) {
    await recordAudit(tx, scope, {
      action: "automation.plan.auto_approve_denied",
      outcome: "negado",
      actorId,
      targetType: "automation_plan",
      targetId: id,
      params: { plan_id: id, reason: "solicitante_e_reprovador", sod_policy: plan.sod_policy },
      correlationId,
    });
    return { denied: true as const };
  }
  // Simetria com approvePlan / contrato: plano vencido não aceita reprovação manual.
  if (plan.expires_at && plan.expires_at <= new Date()) throw new DomainError(409, "plano_expirado");
  // B-024: verificar integridade do preview antes de reprovar.
  assertPreviewHash(plan);
  const updated = await transition(tx, scope, actorId, id, ["aguardando_aprovacao"], "reprovado", "automation.plan.rejected", { justificativa }, correlationId);
  return { denied: false as const, plan: updated };
}

export async function cancelPlan(tx: postgres.TransactionSql, scope: Scope, actorId: string, id: string, reason: string | undefined, correlationId: string, actorRole?: string) {
  if (actorRole === "engenheiro") {
    const plan = await load(tx, id);
    if (!plan || plan.created_by !== actorId) throw new DomainError(403, "acesso_negado");
  }
  return transition(tx, scope, actorId, id, ["rascunho", "aguardando_aprovacao", "requer_revisao"], "cancelado", "automation.plan.cancelled", { reason: reason ?? null }, correlationId);
}

/**
 * Preview HTTP canônico: mesmas linhas de `buildPreview` usadas no
 * `preview_hash` na criação — sem reconstruir texto paralelo.
 */
export function previewFromPlan(plan: AutomationPlan) {
  return {
    plan_id: plan.id,
    diff_lines: buildPreview(plan.plan_structured),
    impact_notes: "Proposta para revisão humana; nenhuma alteração foi executada.",
    estimated_risk: plan.plan_structured.estimated_risk,
    preview_hash: plan.preview_hash,
  };
}
