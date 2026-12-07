import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import { resolvePrincipal } from "../rbac/principal.js";
import type { Scope } from "../scope/context.js";
import type { BancoCurto, DependenciasLaunch } from "./awx-launch.js";
import { AwxClientError, type AwxClient } from "./awx-types.js";
import { dispararRollback } from "./rollback.js";

/**
 * B-048 · Intenção de rollback automático.
 *
 * A linha nasce na transação do callback. O HTTP só corre depois do commit,
 * e só a partir de `pendente`. `tentativa_iniciada` e `resultado_incerto`
 * não voltam a `pendente`: o AWX pode ter recebido o pedido. Não há
 * reconciliador geral nem entrega exatamente uma vez. A única consulta é
 * GET do `awx_job_id` já gravado na compensação.
 */

export type StatusIntencaoRollback =
  | "pendente"
  | "tentativa_iniciada"
  | "launch_confirmado"
  | "resultado_incerto"
  | "recusa_definitiva";

export type IntencaoRollbackVista = {
  status: StatusIntencaoRollback;
  created_at: Date;
  updated_at: Date;
  execution_id: string;
  compensation_execution_id: string | null;
  correlation_id: string;
  diagnostico: string;
};

const TEXTO_INCERTO =
  "O resultado do envio não foi confirmado. Um novo launch automático está bloqueado para evitar duplicidade.";

export function diagnosticoIntencao(status: StatusIntencaoRollback): string {
  switch (status) {
    case "pendente":
      return "Rollback automático ainda não foi enviado.";
    case "tentativa_iniciada":
    case "resultado_incerto":
      return TEXTO_INCERTO;
    case "launch_confirmado":
      return "O envio do rollback foi associado a um job. Isso não confirma que o rollback terminou.";
    case "recusa_definitiva":
      return "O rollback automático foi recusado. Não há novo launch automático.";
    default: {
      const _nunca: never = status;
      return _nunca;
    }
  }
}

export async function lerIntencaoDaExecucao(
  tx: postgres.TransactionSql,
  executionId: string,
): Promise<IntencaoRollbackVista | null> {
  const [exec] = await tx<{ compensates_execution_id: string | null }[]>`
    select compensates_execution_id
      from automation_execution
     where id = ${executionId}`;
  if (!exec) return null;
  const origem = exec.compensates_execution_id ?? executionId;
  const [intent] = await tx<{
    status: StatusIntencaoRollback;
    created_at: Date;
    updated_at: Date;
    execution_id: string;
    correlation_id: string;
  }[]>`
    select status, created_at, updated_at, execution_id, correlation_id
      from automation_rollback_intent
     where execution_id = ${origem}`;
  if (!intent) return null;
  const compensacoes = await tx<{ id: string }[]>`
    select id
      from automation_execution
     where compensates_execution_id = ${origem}
     order by created_at`;
  return {
    status: intent.status,
    created_at: intent.created_at,
    updated_at: intent.updated_at,
    execution_id: intent.execution_id,
    compensation_execution_id: compensacoes.length === 1 ? compensacoes[0]!.id : null,
    correlation_id: intent.correlation_id,
    diagnostico: diagnosticoIntencao(intent.status),
  };
}

export type ResumoIntencaoSemDesfecho = {
  status: "pendente" | "tentativa_iniciada" | "resultado_incerto";
  total: number;
  mais_antiga: Date;
  atualizada_em: Date;
};

export async function resumirIntencoesSemDesfecho(
  tx: postgres.TransactionSql,
): Promise<ResumoIntencaoSemDesfecho[]> {
  return tx<ResumoIntencaoSemDesfecho[]>`
    select status, count(*)::int as total,
           min(created_at) as mais_antiga,
           max(updated_at) as atualizada_em
      from automation_rollback_intent
     where status in ('pendente', 'tentativa_iniciada', 'resultado_incerto')
     group by status
     order by status`;
}

export type RollbackAutomaticoPendente = {
  intentId: string;
  escopo: Scope;
  executionId: string;
  correlationId: string;
};

type LinhaLista = {
  id: string;
  org_id: string;
  environment_id: string;
  execution_id: string;
  correlation_id: string;
};

async function fixar(tx: postgres.TransactionSql, escopo: Scope): Promise<void> {
  await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                  set_config('app.current_env', ${escopo.environmentId}, true)`;
}

export async function registrarIntencaoRollback(
  tx: postgres.TransactionSql,
  escopo: Scope,
  exec: { id: string; correlation_id: string },
): Promise<RollbackAutomaticoPendente | null> {
  const inserted = await tx<{ id: string }[]>`
    insert into automation_rollback_intent (
      org_id, environment_id, execution_id, correlation_id, status
    ) values (
      ${escopo.orgId},
      ${escopo.environmentId},
      ${exec.id},
      ${exec.correlation_id},
      'pendente'
    )
    on conflict (execution_id) do nothing
    returning id`;
  const intentId = inserted[0]?.id;
  if (intentId) {
    return {
      intentId,
      escopo,
      executionId: exec.id,
      correlationId: exec.correlation_id,
    };
  }

  const [existing] = await tx<{ id: string; status: StatusIntencaoRollback }[]>`
    select id, status
      from automation_rollback_intent
     where execution_id = ${exec.id}`;
  if (existing?.status !== "pendente") return null;
  return {
    intentId: existing.id,
    escopo,
    executionId: exec.id,
    correlationId: exec.correlation_id,
  };
}

/** Callback da compensação pode fechar a intenção. Não mexe na execução. */
export async function concluirIntencaoPeloCallback(
  tx: postgres.TransactionSql,
  compensatesExecutionId: string,
): Promise<void> {
  await tx`
    update automation_rollback_intent
       set status = 'launch_confirmado',
           updated_at = now()
     where execution_id = ${compensatesExecutionId}
       and status in ('tentativa_iniciada', 'resultado_incerto')`;
}

async function marcar(
  db: BancoCurto,
  pendente: RollbackAutomaticoPendente,
  status: Exclude<StatusIntencaoRollback, "pendente" | "tentativa_iniciada">,
): Promise<void> {
  await db.begin(async (tx) => {
    await fixar(tx, pendente.escopo);
    await tx`
      update automation_rollback_intent
         set status = ${status},
             updated_at = now()
       where id = ${pendente.intentId}
         and status = 'tentativa_iniciada'`;
  });
}

async function auditarRecusa(
  db: BancoCurto,
  pendente: RollbackAutomaticoPendente,
  reason: string,
): Promise<void> {
  await db.begin(async (tx) => {
    await fixar(tx, pendente.escopo);
    await recordAudit(tx, pendente.escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: null,
      targetType: "automation_execution",
      targetId: pendente.executionId,
      params: {
        execution_id: pendente.executionId,
        reason,
        correlation_id: pendente.correlationId,
      },
      correlationId: pendente.correlationId,
    });
  });
}

/**
 * Claim e guards numa transação curta; HTTP fora dela.
 * A janela automática continua isenta (D-5-B-03, `skipWindow`).
 * Principal e os guards de `dispararRollback` são lidos de novo aqui.
 */
export async function processarIntencaoRollback(
  db: BancoCurto,
  pendente: RollbackAutomaticoPendente,
  deps: DependenciasLaunch = {},
): Promise<void> {
  const claim = await db.begin(async (tx) => {
    await fixar(tx, pendente.escopo);
    const [travada] = await tx<{ id: string }[]>`
      select id
        from automation_rollback_intent
       where id = ${pendente.intentId}
         and status = 'pendente'
       for update`;
    if (!travada) return { tipo: "ocupada" as const };

    const [exec] = await tx<{ executed_by: string }[]>`
      select executed_by
        from automation_execution
       where id = ${pendente.executionId}`;
    if (!exec) {
      await tx`
        update automation_rollback_intent
           set status = 'recusa_definitiva', updated_at = now()
         where id = ${pendente.intentId}
           and status = 'pendente'`;
      return { tipo: "recusa" as const, reason: "execucao_nao_encontrada" };
    }

    const resolved = await resolvePrincipal(
      tx,
      exec.executed_by,
      pendente.escopo.orgId,
      pendente.escopo.environmentId,
    );
    if (!resolved.ok) {
      await tx`
        update automation_rollback_intent
           set status = 'recusa_definitiva', updated_at = now()
         where id = ${pendente.intentId}
           and status = 'pendente'`;
      return { tipo: "recusa" as const, reason: resolved.reason };
    }

    const tomadas = await tx<{ id: string }[]>`
      update automation_rollback_intent
         set status = 'tentativa_iniciada', updated_at = now()
       where id = ${pendente.intentId}
         and status = 'pendente'
      returning id`;
    if (tomadas.length === 0) return { tipo: "ocupada" as const };
    return {
      tipo: "pronta" as const,
      ator: {
        userId: exec.executed_by,
        principal: {
          role: resolved.role,
          unitRestriction: resolved.unitRestriction,
        },
      },
    };
  });

  if (claim.tipo === "ocupada") return;
  if (claim.tipo === "recusa") {
    await auditarRecusa(db, pendente, claim.reason);
    return;
  }

  try {
    const criado = await dispararRollback(
      db,
      pendente.escopo,
      claim.ator,
      pendente.executionId,
      `${pendente.correlationId}:auto-rollback`,
      deps,
      { skipWindow: true, automatico: true },
    );
    await marcar(
      db,
      pendente,
      criado.awx_job_id ? "launch_confirmado" : "resultado_incerto",
    );
  } catch (erro) {
    if (erro instanceof DomainError && erro.code === "launch_incerto") {
      await marcar(db, pendente, "resultado_incerto");
      return;
    }
    if (erro instanceof DomainError) {
      await marcar(db, pendente, "recusa_definitiva");
      await auditarRecusa(db, pendente, erro.code);
      return;
    }
    await marcar(db, pendente, "resultado_incerto");
    throw erro;
  }
}

export async function dispararRollbackAutomatico(
  db: BancoCurto,
  pendente: RollbackAutomaticoPendente,
  deps: DependenciasLaunch = {},
): Promise<void> {
  await processarIntencaoRollback(db, pendente, deps);
}

/** Retoma só `pendente`. Não relança tentativa iniciada nem resultado incerto. */
export async function retomarIntencoesRollbackPendentes(
  db: BancoCurto,
  deps: DependenciasLaunch = {},
): Promise<void> {
  const lista = await db.begin((tx) =>
    tx<LinhaLista[]>`select * from list_rollback_intents_pendentes()`,
  );
  for (const item of lista) {
    try {
      await processarIntencaoRollback(db, {
        intentId: item.id,
        escopo: { orgId: item.org_id, environmentId: item.environment_id },
        executionId: item.execution_id,
        correlationId: item.correlation_id,
      }, deps);
    } catch {
      // O estado já ficou em resultado_incerto. O ciclo segue para a próxima.
    }
  }
}

export type ResultadoReconciliacao =
  | "associado"
  | "sem_job"
  | "ausente"
  | "ambiguo"
  | "indisponivel"
  | "divergente"
  | "sem_vinculo"
  | "inalterado"
  | "sem_consulta";

/**
 * Lê um job só quando a compensação única já tem `awx_job_id` gravado
 * pela plataforma, no mesmo par da intenção e da execução de origem.
 * O id consultado é o da linha, não um valor vindo do cliente.
 * `GET` usa o cliente AWX do processo (a mesma configuração do launch).
 * Sem `extra_vars.execution_id` igual ao id da compensação, a coincidência
 * do número não confirma: o estado fica e o diagnóstico continua o da
 * incerteza. Não audita leitura nem transição que não ocorreu.
 * Não faz POST, não altera a execução e não grava rollback concluído.
 */
export async function reconciliarIntencaoSomenteLeitura(
  db: BancoCurto,
  pendente: RollbackAutomaticoPendente,
  awx: Pick<AwxClient, "obterJob">,
): Promise<ResultadoReconciliacao> {
  const compensacoes = await db.begin(async (tx) => {
    await fixar(tx, pendente.escopo);
    const [vinculo] = await tx<{ id: string }[]>`
      select i.id
        from automation_rollback_intent i
        join automation_execution o
          on o.id = i.execution_id
         and o.org_id = i.org_id
         and o.environment_id = i.environment_id
       where i.id = ${pendente.intentId}
         and i.execution_id = ${pendente.executionId}`;
    if (!vinculo) return [];
    return tx<{ id: string; awx_job_id: string | null }[]>`
      select c.id, c.awx_job_id
        from automation_execution c
        join automation_rollback_intent i
          on i.execution_id = c.compensates_execution_id
         and c.org_id = i.org_id
         and c.environment_id = i.environment_id
       where i.id = ${pendente.intentId}
         and c.compensates_execution_id = ${pendente.executionId}`;
  });
  if (compensacoes.length === 0) return "sem_vinculo";
  const jobs = [...new Set(
    compensacoes
      .map((linha) => linha.awx_job_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  )];
  if (compensacoes.length !== 1 || jobs.length !== 1) {
    return jobs.length > 1 || compensacoes.length > 1 ? "ambiguo" : "sem_job";
  }
  const jobId = jobs[0]!;
  const compensationId = compensacoes[0]!.id;
  if (!awx.obterJob) return "sem_consulta";

  let leitura;
  try {
    leitura = await awx.obterJob(jobId);
  } catch (erro) {
    if (erro instanceof AwxClientError) return "indisponivel";
    throw erro;
  }
  if (leitura.tipo !== "identificado" || leitura.id !== jobId) {
    return leitura.tipo === "ausente" ? "ausente" : "ambiguo";
  }
  if (leitura.executionId !== compensationId) {
    return leitura.executionId ? "divergente" : "sem_vinculo";
  }

  const confirmadas = await db.begin(async (tx) => {
    await fixar(tx, pendente.escopo);
    return tx<{ id: string }[]>`
      update automation_rollback_intent
         set status = 'launch_confirmado', updated_at = now()
       where id = ${pendente.intentId}
         and execution_id = ${pendente.executionId}
         and status in ('pendente', 'tentativa_iniciada', 'resultado_incerto')
      returning id`;
  });
  return confirmadas.length === 1 ? "associado" : "inalterado";
}

/** Fora do lease. Falha de lista ou de AWX não relança e não derruba o ciclo. */
export async function reconciliarIntencoesSomenteLeitura(
  db: BancoCurto,
  awx?: Pick<AwxClient, "obterJob">,
): Promise<void> {
  let lista: LinhaLista[];
  try {
    lista = await db.begin((tx) =>
      tx<LinhaLista[]>`select * from list_rollback_intents_sem_desfecho()`,
    );
  } catch {
    return;
  }
  const cliente = awx ?? (await import("./awx-client.js")).clienteAwx;
  for (const item of lista) {
    try {
      await reconciliarIntencaoSomenteLeitura(db, {
        intentId: item.id,
        escopo: { orgId: item.org_id, environmentId: item.environment_id },
        executionId: item.execution_id,
        correlationId: item.correlation_id,
      }, cliente);
    } catch {
      // Estado e diagnóstico permanecem. Ausência ou falha não autoriza launch.
    }
  }
}
