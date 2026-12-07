import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import { resolvePrincipal } from "../rbac/principal.js";
import type { Scope } from "../scope/context.js";
import type { AwxCallbackBody } from "./awx-types.js";
import {
  concluirIntencaoPeloCallback,
  registrarIntencaoRollback,
  type RollbackAutomaticoPendente,
} from "./rollback-intent.js";
import { resolverAlvoDispositivo } from "./precheck.js";
import { isRouterOsVlanHwPlaybookSlug } from "./routeros-playbook-slugs.js";
import { isCmlIosxeVlanHwPlaybookSlug } from "./cml-iosxe-playbook-slugs.js";
import {
  alvoRequerSessaoEscritaSc134,
  resolverBindingLabAtivo,
} from "./sc134-write-session.js";
import type { ExecutionStatus, PlanStatus } from "./types.js";

/**
 * T932 · Aplicação do callback AWX (ADR-0030).
 * Escopo já fixado pelo chamador a partir da **claim**, nunca de `org_id` no corpo.
 */

const TERMINAIS: ReadonlySet<ExecutionStatus> = new Set([
  "sucesso",
  "sucesso_parcial",
  "falhou",
  "pos_checagem_falhou",
  "cancelado",
  "rollback_concluido",
  "rollback_falhou",
]);

const CALLBACK_PERMITIDOS: ReadonlySet<ExecutionStatus> = new Set([
  "em_execucao",
  "pos_checagem",
  "sucesso",
  "sucesso_parcial",
  "falhou",
  "pos_checagem_falhou",
  "cancelado",
  "rollback_pendente",
  "rollback_em_execucao",
  "rollback_concluido",
  "rollback_falhou",
]);

function declaraAlvoFalho(
  partial: Record<string, unknown> | null | undefined,
): boolean {
  if (!partial || !Object.prototype.hasOwnProperty.call(partial, "fail")) return false;
  const fail = partial.fail;
  if (Array.isArray(fail)) return fail.length > 0;
  // Chave presente e que não é lista vazia: string, objeto ou null não pode
  // fechar como sucesso. Lista vazia continua “sem alvo falho”.
  return true;
}

function statusDoPlano(status: ExecutionStatus): PlanStatus | null {
  switch (status) {
    case "sucesso":
      return "executado";
    case "sucesso_parcial":
      return "executado_parcial";
    case "falhou":
      return "falhou";
    case "pos_checagem_falhou":
      return "pos_checagem_falhou";
    case "cancelado":
      return "cancelado_execucao";
    default:
      return null;
  }
}

function acaoAuditoria(status: ExecutionStatus): string {
  if (status === "sucesso_parcial") return "automation.execution.partial";
  if (status === "sucesso" || status === "falhou" || status === "pos_checagem_falhou") {
    return "automation.execution.completed";
  }
  if (status === "cancelado") return "automation.execution.cancelled";
  if (status === "rollback_concluido" || status === "rollback_falhou") {
    return "automation.rollback.completed";
  }
  return "automation.execution.callback";
}

type ExecRow = {
  id: string;
  plan_id: string;
  playbook_id: string;
  status: ExecutionStatus;
  awx_job_id: string | null;
  correlation_id: string;
  executed_by: string;
  compensates_execution_id: string | null;
  partial_targets: Record<string, unknown> | null;
};

type PlaybookRollbackRow = {
  rollback_declared: boolean;
  rollback_mode: "automatico" | "humano";
  slug: string | null;
};

async function alvoProibidoRollbackAutomaticoHw(
  tx: postgres.TransactionSql,
  exec: ExecRow,
  playbookSlug: string | null,
): Promise<boolean | "ambiguo" | "binding_ambiguo"> {
  if (isRouterOsVlanHwPlaybookSlug(playbookSlug)) return true;
  if (isCmlIosxeVlanHwPlaybookSlug(playbookSlug)) return true;

  const [plan] = await tx<{ plan_structured: { target?: string } | null }[]>`
    select plan_structured from automation_plan where id = ${exec.plan_id}`;
  const target =
    typeof plan?.plan_structured?.target === "string" ? plan.plan_structured.target : null;
  const alvo = await resolverAlvoDispositivo(tx, exec.plan_id, target);
  if (alvo.status === "ambiguo") return "ambiguo";
  if (alvo.status !== "unico") return false;
  const deviceId = alvo.id;

  const classe = await resolverBindingLabAtivo(tx, deviceId);
  if (classe.status === "ambiguo") return "binding_ambiguo";
  return Boolean(
    classe.status === "unico" && alvoRequerSessaoEscritaSc134(classe.binding),
  );
}

export type { RollbackAutomaticoPendente } from "./rollback-intent.js";
export { dispararRollbackAutomatico } from "./rollback-intent.js";

async function tentarRollbackAutomatico(
  tx: postgres.TransactionSql,
  escopo: Scope,
  exec: ExecRow,
): Promise<RollbackAutomaticoPendente | null> {
  const [playbook] = await tx<PlaybookRollbackRow[]>`
    select rollback_declared, rollback_mode, slug
      from automation_playbook
     where id = ${exec.playbook_id}`;
  if (!playbook?.rollback_declared || playbook.rollback_mode !== "automatico") return null;

  const proibido = await alvoProibidoRollbackAutomaticoHw(tx, exec, playbook.slug ?? null);
  if (proibido === "ambiguo") {
    await auditarRollbackAutomaticoNegado(tx, escopo, exec, "dispositivo_ambiguo");
    return null;
  }
  if (proibido === "binding_ambiguo") {
    await auditarRollbackAutomaticoNegado(tx, escopo, exec, "binding_lab_ambiguo");
    return null;
  }
  if (proibido) {
    await auditarRollbackAutomaticoNegado(tx, escopo, exec, "rollback_automatico_hw_proibido");
    return null;
  }

  const resolved = await resolvePrincipal(tx, exec.executed_by, escopo.orgId, escopo.environmentId);
  if (!resolved.ok) {
    await auditarRollbackAutomaticoNegado(tx, escopo, exec, resolved.reason);
    return null;
  }

  return registrarIntencaoRollback(tx, escopo, exec);
}

function auditarRollbackAutomaticoNegado(
  tx: postgres.TransactionSql,
  escopo: Scope,
  exec: { id: string; plan_id: string; correlation_id: string },
  reason: string,
): Promise<void> {
  return recordAudit(tx, escopo, {
    action: "automation.execution.denied",
    outcome: "negado",
    actorId: null,
    targetType: "automation_execution",
    targetId: exec.id,
    params: {
      execution_id: exec.id,
      plan_id: exec.plan_id,
      reason,
      correlation_id: exec.correlation_id,
    },
    correlationId: exec.correlation_id,
  });
}

async function sincronizarOriginalRollback(
  tx: postgres.TransactionSql,
  compensatesExecutionId: string,
  status: ExecutionStatus,
): Promise<void> {
  await tx`
    update automation_execution
       set status = ${status},
           finished_at = now(),
           updated_at = now()
     where id = ${compensatesExecutionId}
       and status = 'rollback_pendente'`;
}

/**
 * Atualiza execução a partir do callback. `body.org_id` é deliberadamente
 * ignorado — o escopo já veio da claim (SR-099).
 */
export async function aplicarCallbackAwx(
  tx: postgres.TransactionSql,
  escopo: Scope,
  body: AwxCallbackBody,
): Promise<RollbackAutomaticoPendente | null> {
  // Descarta alegação de tenant no corpo — não entra em set_config nem em audit.
  void body.org_id;

  if (!CALLBACK_PERMITIDOS.has(body.status)) {
    throw new DomainError(409, "invalid_state_transition");
  }

  const [exec] = await tx<ExecRow[]>`
    select id, plan_id, playbook_id, status, awx_job_id, correlation_id,
           executed_by, compensates_execution_id, partial_targets
      from automation_execution
     where id = ${body.execution_id}
       for update`;

  if (!exec) throw new DomainError(404, "execucao_nao_encontrada");

  // Compensação não é execução de ida. O controlador de lab manda `sucesso`
  // quando o rc é 0; isso não pode promover o plano a `executado`.
  // `sucesso_parcial` não é rollback concluído: vira rollback_falhou.
  // `cancelado` também: o plano já está em pos_checagem_falhou, e gravar
  // cancelado na compensação confirmaria a transação no 409 do plano,
  // deixando a ida em rollback_pendente.
  let status = body.status;
  if (exec.compensates_execution_id) {
    if (status === "sucesso") status = "rollback_concluido";
    else if (
      status === "sucesso_parcial"
      || status === "falhou"
      || status === "pos_checagem_falhou"
      || status === "cancelado"
    ) {
      status = "rollback_falhou";
    }
  }

  // Intermediários de rollback não entram por callback, nem na ida nem na
  // compensação. A compensação nasce em rollback_em_execucao; gravar
  // rollback_pendente confirma o 204 e o cancelamento dos dois lados deixa
  // de casar. O desfecho continua no remap de sucesso, falha ou cancelado.
  if (status === "rollback_pendente" || status === "rollback_em_execucao") {
    throw new DomainError(409, "invalid_state_transition");
  }
  // Terminais de rollback não entram pelo callback da ida. A sincronização
  // é que fecha essa linha, e só se ela ainda está rollback_pendente.
  if (
    (status === "rollback_concluido" || status === "rollback_falhou")
    && !exec.compensates_execution_id
  ) {
    throw new DomainError(409, "invalid_state_transition");
  }

  if (exec.awx_job_id && exec.awx_job_id !== body.awx_job_id) {
    throw new DomainError(409, "invalid_state_transition");
  }

  if (TERMINAIS.has(exec.status) && exec.status !== status) {
    throw new DomainError(409, "invalid_state_transition");
  }

  // Ida já em rollback não aceita callback de sucesso/falha da própria linha.
  // O desfecho chega pela compensação e pela sincronização da ida.
  // Os intermediários já foram recusados acima, em qualquer execução.
  if (
    (exec.status === "rollback_pendente" || exec.status === "rollback_em_execucao")
    && status !== "rollback_concluido"
    && status !== "rollback_falhou"
  ) {
    throw new DomainError(409, "invalid_state_transition");
  }

  // sucesso_parcial ≠ sucesso (ADR / OpenAPI).
  if (status === "sucesso" && exec.status === "sucesso_parcial") {
    throw new DomainError(409, "invalid_state_transition");
  }

  // Alvo falho não pode fechar como sucesso nem como rollback concluído.
  // O remap da compensação acontece antes; sem este predicado, sucesso+fail
  // viraria rollback_concluido e sincronizaria a ida. O fail já gravado
  // por um callback anterior conta: o corpo desta requisição pode omitir
  // partial_targets e o UPDATE apagaria a lista ao promover o plano.
  if (
    (declaraAlvoFalho(body.partial_targets) || declaraAlvoFalho(exec.partial_targets))
    && (status === "sucesso" || status === "rollback_concluido")
  ) {
    throw new DomainError(409, "invalid_state_transition");
  }

  const replayTerminal = TERMINAIS.has(exec.status) && exec.status === status;
  const planoStatus = statusDoPlano(status);

  // Replay do mesmo terminal é no-op na linha. O SELECT já está FOR UPDATE.
  // Regravar partial_targets omitido como NULL e finished_at = now() apagava
  // o parcial e reabria o instante de término, com HTTP 204.
  // O savepoint desfaz a execução se o plano já está terminal com outro
  // status: a rota devolve 409 dentro do begin e, sem isto, o postgres.js
  // confirmaria o status novo sem auditoria e sem o plano.
  if (!replayTerminal) {
    const finished = TERMINAIS.has(status);
    // Omissão não apaga evidência já gravada (ok, fail ou o resto).
    // Um objeto sem fail também não apaga fail: o sucesso seguinte
    // promoveria o plano.
    const omitiuParcial = body.partial_targets == null;
    const manterParcial =
      (omitiuParcial && exec.partial_targets != null)
      || (
        declaraAlvoFalho(exec.partial_targets)
        && !declaraAlvoFalho(body.partial_targets)
      );

    await tx.savepoint(async (sp) => {
      // O timeout pode ter fechado a linha entre a leitura e este UPDATE.
      // Sem o predicado do status lido, o callback reabriria um terminal como sucesso
      // ou o trigger de plano terminal viraria 500.
      const atualizadas = await sp<{ id: string }[]>`
        update automation_execution
           set status = ${status},
               awx_job_id = coalesce(awx_job_id, ${body.awx_job_id}),
               partial_targets = case
                 when ${manterParcial} then partial_targets
                 else ${body.partial_targets == null
                   ? null
                   : sp.json(body.partial_targets as postgres.JSONValue)}
               end,
               finished_at = case when ${finished} then now() else finished_at end,
               updated_at = now()
         where id = ${exec.id}
           and status = ${exec.status}
        returning id`;
      if (atualizadas.length === 0) {
        throw new DomainError(409, "invalid_state_transition");
      }

      // Plano já terminal com outro valor não passa do trigger SR-085.
      if (planoStatus) {
        const planos = await sp<{ id: string }[]>`
          update automation_plan
             set status = ${planoStatus}, updated_at = now()
           where id = ${exec.plan_id}
             and (
               status = ${planoStatus}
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
      }
    });
  }

  await recordAudit(tx, escopo, {
    action: acaoAuditoria(status),
    outcome:
      status === "falhou"
      || status === "pos_checagem_falhou"
      || status === "rollback_falhou"
        ? "falha"
        : "sucesso",
    actorId: null,
    targetType: "automation_execution",
    targetId: exec.id,
    params: {
      execution_id: exec.id,
      plan_id: exec.plan_id,
      ...(exec.compensates_execution_id
        ? { compensates_execution_id: exec.compensates_execution_id }
        : {}),
      status,
      awx_job_id: body.awx_job_id,
      correlation_id: exec.correlation_id,
    },
    correlationId: exec.correlation_id,
  });

  if (
    (status === "rollback_concluido" || status === "rollback_falhou")
    && exec.compensates_execution_id
  ) {
    await sincronizarOriginalRollback(tx, exec.compensates_execution_id, status);
  }

  if (exec.compensates_execution_id) {
    await concluirIntencaoPeloCallback(tx, exec.compensates_execution_id);
  }

  if (status === "pos_checagem_falhou") {
    return tentarRollbackAutomatico(tx, escopo, exec);
  }
  return null;
}
