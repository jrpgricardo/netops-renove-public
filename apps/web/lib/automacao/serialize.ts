import type postgres from "postgres";
import { z } from "zod";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import type { ExecutionStatus } from "./types.js";

export type ExecutionView = {
  id: string;
  plan_id: string;
  playbook_id: string;
  window_id: string | null;
  status: ExecutionStatus;
  awx_job_id: string | null;
  correlation_id: string;
  compensates_execution_id: string | null;
  requested_by: string;
  executed_by: string;
  precheck_result: Record<string, unknown> | null;
  postcheck_result: Record<string, unknown> | null;
  partial_targets: Record<string, unknown> | null;
  started_at: Date | null;
  finished_at: Date | null;
  timeout_at: Date;
  created_at: Date;
  updated_at: Date;
};

const cols = `
  id, plan_id, playbook_id, window_id, status, awx_job_id, correlation_id,
  compensates_execution_id, requested_by, executed_by, precheck_result,
  postcheck_result, partial_targets, started_at, finished_at, timeout_at,
  created_at, updated_at`;

const TERMINAIS: ReadonlySet<ExecutionStatus> = new Set([
  "sucesso",
  "sucesso_parcial",
  "falhou",
  "pos_checagem_falhou",
  "cancelado",
  "rollback_concluido",
  "rollback_falhou",
]);

/** Resposta API: nunca inclui segredo; status literal preserva sucesso_parcial. */
export function toExecutionResponse(exec: ExecutionView): Omit<ExecutionView, never> {
  return {
    ...exec,
    // Garantia explícita: parcial ≠ sucesso na superfície.
    status: exec.status === "sucesso_parcial" ? "sucesso_parcial" : exec.status,
  };
}

export async function getExecution(
  tx: postgres.TransactionSql,
  id: string,
): Promise<ExecutionView | null> {
  const [row] = await tx<ExecutionView[]>`
    select ${tx.unsafe(cols)} from automation_execution where id = ${id}`;
  return row ?? null;
}

export type FiltroListaExecucoes = {
  planId: string;
  somenteIda: boolean;
};

const uuidConsulta = z.string().uuid();

/** `plan_id` ausente preserva a lista global. `papel=ida` só vale junto do plano. */
export function lerConsultaExecucoes(url: URL):
  | { ok: true; page: number; filtro?: FiltroListaExecucoes }
  | { ok: false } {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const planRaw = url.searchParams.get("plan_id");
  const papel = url.searchParams.get("papel");
  if (papel !== null && papel !== "ida") return { ok: false };
  if (papel === "ida" && planRaw === null) return { ok: false };
  if (planRaw === null) return { ok: true, page };
  if (!uuidConsulta.safeParse(planRaw).success) return { ok: false };
  return { ok: true, page, filtro: { planId: planRaw, somenteIda: papel === "ida" } };
}

/**
 * Sem filtro: as 50 mais recentes do par, como antes.
 * Com plano: o filtro entra antes da ordenação e do limite.
 * `somenteIda` restringe à execução de origem (`compensates_execution_id` nulo),
 * também antes do limite, para uma compensação mais nova não ocultar a ida.
 * Terminais permanecem. Empate de `created_at` desempata por `id`.
 */
export async function listExecutions(
  tx: postgres.TransactionSql,
  page: number,
  filtro?: FiltroListaExecucoes,
): Promise<{ items: ExecutionView[]; total: number }> {
  const offset = (page - 1) * 50;
  if (!filtro) {
    const items = await tx<ExecutionView[]>`
      select ${tx.unsafe(cols)} from automation_execution
       order by created_at desc limit 50 offset ${offset}`;
    const [count] = await tx<{ total: number }[]>`
      select count(*)::int as total from automation_execution`;
    return { items, total: count?.total ?? 0 };
  }
  if (filtro.somenteIda) {
    const items = await tx<ExecutionView[]>`
      select ${tx.unsafe(cols)} from automation_execution
       where plan_id = ${filtro.planId}
         and compensates_execution_id is null
       order by created_at desc, id desc
       limit 50 offset ${offset}`;
    const [count] = await tx<{ total: number }[]>`
      select count(*)::int as total from automation_execution
       where plan_id = ${filtro.planId}
         and compensates_execution_id is null`;
    return { items, total: count?.total ?? 0 };
  }
  const items = await tx<ExecutionView[]>`
    select ${tx.unsafe(cols)} from automation_execution
     where plan_id = ${filtro.planId}
     order by created_at desc, id desc
     limit 50 offset ${offset}`;
  const [count] = await tx<{ total: number }[]>`
    select count(*)::int as total from automation_execution
     where plan_id = ${filtro.planId}`;
  return { items, total: count?.total ?? 0 };
}

/**
 * T944 · Cancelar execução não-terminal; audita; plano → cancelado_execucao.
 * Não chama AWX real (mock opcional futuro).
 */
export async function cancelExecution(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  executionId: string,
  reason: string | undefined,
  correlationId: string,
): Promise<ExecutionView> {
  const exec = await getExecution(tx, executionId);
  if (!exec) throw new DomainError(404, "execucao_nao_encontrada");

  const [locked] = await tx<{
    status: ExecutionStatus;
    compensates_execution_id: string | null;
  }[]>`
    select status, compensates_execution_id
      from automation_execution
     where id = ${executionId}
       for update`;
  if (!locked) throw new DomainError(404, "execucao_nao_encontrada");
  if (TERMINAIS.has(locked.status)) {
    throw new DomainError(409, "invalid_state_transition");
  }
  // A ida em rollback_pendente não se cancela sozinha: a compensação ficaria viva.
  // Uma execução que não é compensação em rollback_em_execucao também não.
  // A compensação nasce já em rollback_em_execucao (tentarLaunchAwx); cancelá-la
  // falha os dois lados no ramo abaixo.
  if (
    !(
      locked.compensates_execution_id
      && locked.status === "rollback_em_execucao"
    )
    && (locked.status === "rollback_pendente" || locked.status === "rollback_em_execucao")
  ) {
    throw new DomainError(409, "invalid_state_transition");
  }

  // A compensação nasce com o plano já em pos_checagem_falhou. Gravar
  // cancelado e depois lançar 409 confirma a linha: a rota devolve o erro
  // dentro do begin. O callback já trata cancelado como rollback_falhou.
  if (locked.compensates_execution_id) {
    const falhas = await tx<{ id: string }[]>`
      update automation_execution
         set status = 'rollback_falhou',
             finished_at = now(),
             updated_at = now()
       where id = ${executionId}
         and status = ${locked.status}
      returning id`;
    if (falhas.length === 0) {
      throw new DomainError(409, "invalid_state_transition");
    }
    await tx`
      update automation_execution
         set status = 'rollback_falhou',
             finished_at = now(),
             updated_at = now()
       where id = ${locked.compensates_execution_id}
         and status = 'rollback_pendente'`;
    await recordAudit(tx, escopo, {
      action: "automation.rollback.completed",
      outcome: "falha",
      actorId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        execution_id: executionId,
        plan_id: exec.plan_id,
        compensates_execution_id: locked.compensates_execution_id,
        status: "rollback_falhou",
        awx_job_id: exec.awx_job_id,
        reason: reason?.slice(0, 200) ?? null,
        correlation_id: correlationId,
      },
      correlationId,
    });
    const atualizada = await getExecution(tx, executionId);
    if (!atualizada) throw new Error("execução sumiu após cancelamento");
    return atualizada;
  }

  // Outra execução pode ter fechado o plano. Sem predicado, o trigger
  // SR-085 vira HTTP 500. O savepoint desfaz o cancelado se o plano não
  // aceitar a transição: a rota devolve 409 dentro do begin.
  await tx.savepoint(async (sp) => {
    const canceladas = await sp<{ id: string }[]>`
      update automation_execution
         set status = 'cancelado',
             finished_at = now(),
             updated_at = now()
       where id = ${executionId}
         and status = ${locked.status}
      returning id`;
    if (canceladas.length === 0) {
      throw new DomainError(409, "invalid_state_transition");
    }

    const planos = await sp<{ id: string }[]>`
      update automation_plan
         set status = 'cancelado_execucao', updated_at = now()
       where id = ${exec.plan_id}
         and (
           status = 'cancelado_execucao'
           or status not in (
             'reprovado', 'expirado', 'cancelado',
             'executado', 'executado_parcial', 'falhou',
             'pos_checagem_falhou', 'cancelado_execucao'
           )
         )
      returning id`;
    if (planos.length === 0) {
      throw new DomainError(409, "invalid_state_transition");
    }

    await recordAudit(sp, escopo, {
      action: "automation.execution.cancelled",
      outcome: "sucesso",
      actorId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        execution_id: executionId,
        plan_id: exec.plan_id,
        status: "cancelado",
        awx_job_id: exec.awx_job_id,
        reason: reason?.slice(0, 200) ?? null,
        correlation_id: correlationId,
      },
      correlationId,
    });
  });

  const updated = await getExecution(tx, executionId);
  if (!updated) throw new Error("execução sumiu após cancelamento");
  return updated;
}

/**
 * Pós-check mínimo: grava resultado sem promover sucesso_parcial → sucesso.
 */
export async function applyPostcheck(
  tx: postgres.TransactionSql,
  executionId: string,
  result: Record<string, unknown>,
  nextStatus: ExecutionStatus,
): Promise<void> {
  if (nextStatus === "sucesso") {
    const exec = await getExecution(tx, executionId);
    if (
      exec?.status === "sucesso_parcial"
      || exec?.status === "rollback_pendente"
      || exec?.status === "rollback_em_execucao"
    ) {
      throw new DomainError(409, "invalid_state_transition");
    }
  }
  await tx`
    update automation_execution
       set postcheck_result = ${tx.json(result as postgres.JSONValue)},
           status = ${nextStatus},
           updated_at = now()
     where id = ${executionId}`;
}
