import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import {
  emitirClaimAwxCallback,
  type AssinadorTransit,
} from "../identity/claim.js";
import { transitFromEnv } from "../identity/transit.js";
import type { Scope } from "../scope/context.js";
import { clienteAwx } from "./awx-client.js";
import {
  resolverSegredoParaLaunch,
  type AtorLaunch,
} from "./awx-secret-bridge.js";
import type { AwxClient } from "./awx-types.js";
import { AwxClientError } from "./awx-types.js";
import type { ExecutionStatus, PlanStatus, SodPolicy } from "./types.js";
import { exigeSegregacaoPessoas } from "./sod-policy.js";

/**
 * T930/T931/T935/T1043 · Orquestração de launch AWX na web.
 * Fail-closed: AWX fora → plano permanece `aprovado`, zero linha de
 * execução, zero job órfão — EXCETO quando a execução já foi persistida
 * antes do launch (Opção A): aí o cancelamento do job órfão fica a cargo
 * do operador; a claim só existe após o INSERT.
 *
 * Ordem Opção A (PM 2026-09-13): INSERT execution → emitir claim → launch.
 */

export type PedidoLaunch = {
  planId: string;
  playbookId: string;
  credentialId: string;
  windowId: string | null;
  executedBy: string;
  correlationId: string;
  /** Extra vars seguros (sem senha). */
  extraVars: Record<string, unknown>;
  /** T960 · execução compensatória aponta à ida. */
  compensatesExecutionId?: string;
};

export type DesfechoLaunch =
  | {
      ok: true;
      executionId: string;
      awxJobId: string;
      status: ExecutionStatus;
    }
  | { ok: false; codigo: string };

type PlanoRow = {
  id: string;
  status: PlanStatus;
  created_by: string;
  sod_policy: SodPolicy;
};

type PlaybookRow = {
  id: string;
  active: boolean;
  awx_job_template_id: string;
};

export type DependenciasLaunch = {
  awx?: AwxClient;
  /** Duplo de Transit nos testes; produção usa `transitFromEnv()`. */
  assinador?: AssinadorTransit;
  /** Audience exclusiva callback (Opção A); default `AWX_CALLBACK_CLAIM_AUDIENCE`. */
  callbackAudiencia?: string;
  /** Nome da identidade mTLS do lab (`sub` da claim); default `awx-lab`. */
  awxLabServiceName?: string;
};

/**
 * Dispara job AWX para plano `aprovado` + playbook catalogado ativo.
 * Não expõe rota; W7 chama esta função após janela/pré-check.
 */
export async function tentarLaunchAwx(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  deps: DependenciasLaunch = {},
): Promise<DesfechoLaunch> {
  const awx = deps.awx ?? clienteAwx;

  const isRollback = Boolean(pedido.compensatesExecutionId);

  const [plano] = await tx<PlanoRow[]>`
    select id, status, created_by, sod_policy
      from automation_plan
     where id = ${pedido.planId}
       for update`;
  if (!plano) throw new DomainError(404, "plano_nao_encontrado");
  if (isRollback) {
    if (plano.status !== "pos_checagem_falhou") {
      throw new DomainError(409, "invalid_state_transition");
    }
  } else if (plano.status !== "aprovado") {
    throw new DomainError(409, "invalid_state_transition");
  }
  // ADR-0039 C: segregacao_funcoes só sob strict.
  if (exigeSegregacaoPessoas(plano.sod_policy) && pedido.executedBy === plano.created_by) {
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_plan",
      targetId: pedido.planId,
      params: {
        plan_id: pedido.planId,
        reason: "segregacao_funcoes",
        correlation_id: pedido.correlationId,
        sod_policy: plano.sod_policy,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo: "segregacao_funcoes" };
  }

  const [playbook] = await tx<PlaybookRow[]>`
    select id, active, awx_job_template_id
      from automation_playbook where id = ${pedido.playbookId}`;
  if (!playbook || !playbook.active) {
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_playbook",
      targetId: pedido.playbookId,
      params: {
        plan_id: pedido.planId,
        reason: playbook ? "playbook_inativo" : "playbook_nao_catalogado",
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo: playbook ? "playbook_inativo" : "playbook_nao_catalogado" };
  }

  try {
    await awx.assertJobTemplateExists(playbook.awx_job_template_id);
  } catch (erro) {
    const codigo =
      erro instanceof AwxClientError && erro.codigo === "job_template_inexistente"
        ? "playbook_nao_catalogado"
        : "motor_indisponivel";
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_plan",
      targetId: pedido.planId,
      params: {
        plan_id: pedido.planId,
        reason: codigo,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo };
  }

  const ponte = await resolverSegredoParaLaunch(
    tx, escopo, ator, pedido.correlationId, pedido.credentialId,
  );
  if (!ponte.ok) {
    return { ok: false, codigo: ponte.motivo };
  }

  // Segredo só em memória daqui até o fim desta função.
  const segredo = ponte.segredo;

  const status: ExecutionStatus = isRollback ? "rollback_em_execucao" : "em_execucao";
  // Opção A: execution_id ANTES do launch — claim bindada precisa existir.
  const [exec] = await tx<{ id: string }[]>`
    insert into automation_execution
      (org_id, environment_id, plan_id, playbook_id, window_id, status,
       awx_job_id, correlation_id, requested_by, executed_by,
       compensates_execution_id, started_at)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${pedido.planId}, ${pedido.playbookId},
       ${pedido.windowId}, ${status}, ${null}, ${pedido.correlationId},
       ${plano.created_by}, ${pedido.executedBy},
       ${pedido.compensatesExecutionId ?? null}, now())
    returning id`;
  if (!exec) throw new Error("execução não persistida");

  const fecharSemJob = async (motivo: string) => {
    const desfecho: ExecutionStatus = isRollback ? "rollback_falhou" : "falhou";
    await tx`
      update automation_execution
         set status = ${desfecho},
             finished_at = now(),
             updated_at = now()
       where id = ${exec.id}`;
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: exec.id,
      params: {
        plan_id: pedido.planId,
        execution_id: exec.id,
        reason: motivo,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false as const, codigo: motivo };
  };

  const audiencia =
    deps.callbackAudiencia ??
    process.env.AWX_CALLBACK_CLAIM_AUDIENCE ??
    "";
  if (!audiencia) {
    return fecharSemJob("callback_audiencia_ausente");
  }

  const serviceName = deps.awxLabServiceName ?? process.env.AWX_LAB_SERVICE_NAME ?? "awx-lab";
  let callbackClaim: string;
  try {
    const assinador = deps.assinador ?? transitFromEnv();
    callbackClaim = await emitirClaimAwxCallback(
      assinador,
      {
        ok: true,
        id: serviceName,
        name: serviceName,
        authorizedActions: ["awx.callback"],
      },
      {
        audiencia,
        correlationId: pedido.correlationId,
        escopo: { orgId: escopo.orgId, environmentId: escopo.environmentId },
        executionId: exec.id,
      },
    );
  } catch {
    return fecharSemJob("claim_callback_indisponivel");
  }

  let jobId: string;
  try {
    const r = await awx.launch({
      jobTemplateId: playbook.awx_job_template_id,
      extraVars: { ...pedido.extraVars, execution_id: exec.id },
      deviceSecret: { authMethod: segredo.authMethod, fields: { ...segredo.fields } },
      callbackClaim,
      // Sem --limit: o inventário lab é estático e versionado (ADR-0034/0036).
      // Passar correlationId como limit fazia o Ansible não casar host algum.
    });
    jobId = r.jobId;
  } catch {
    return fecharSemJob("motor_indisponivel");
  }

  await tx`
    update automation_execution
       set awx_job_id = ${jobId}
     where id = ${exec.id}`;

  if (!isRollback) {
    // Plano já terminal não pode voltar a em_execucao. O predicado evita
    // o trigger SR-085 e o HTTP 500; zero linhas é 409.
    const planos = await tx<{ id: string }[]>`
      update automation_plan
         set status = 'em_execucao', updated_at = now()
       where id = ${pedido.planId}
         and (
           status = 'em_execucao'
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

  await recordAudit(tx, escopo, {
    action: isRollback ? "automation.rollback.started" : "automation.execution.started",
    outcome: "sucesso",
    actorId: ator.userId,
    targetType: "automation_execution",
    targetId: exec.id,
    params: {
      plan_id: pedido.planId,
      execution_id: exec.id,
      playbook_id: pedido.playbookId,
      window_id: pedido.windowId,
      ...(pedido.compensatesExecutionId
        ? { compensates_execution_id: pedido.compensatesExecutionId }
        : {}),
      status,
      awx_job_id: jobId,
      correlation_id: pedido.correlationId,
    },
    correlationId: pedido.correlationId,
  });

  return { ok: true, executionId: exec.id, awxJobId: jobId, status };
}

/**
 * B-030 · Launch de executar fora da transação.
 * Rollback continua em `tentarLaunchAwx` dentro da TX de quem chama.
 */
export type BancoCurto = {
  begin: <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) => Promise<T>;
};

const STATUS_TERMINAL: ReadonlySet<ExecutionStatus> = new Set([
  "sucesso",
  "sucesso_parcial",
  "falhou",
  "pos_checagem_falhou",
  "cancelado",
  "rollback_concluido",
  "rollback_falhou",
]);

async function fixarEscopo(tx: postgres.TransactionSql, escopo: Scope): Promise<void> {
  await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                  set_config('app.current_env', ${escopo.environmentId}, true)`;
}

type LinhaExecucao = { id: string; status: ExecutionStatus; awx_job_id: string | null };

function desfechoDaLinha(linha: LinhaExecucao): DesfechoLaunch {
  return {
    ok: true,
    executionId: linha.id,
    awxJobId: linha.awx_job_id ?? "",
    status: linha.status,
  };
}

async function fecharDefinitivo(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  executionId: string,
  codigo: string,
): Promise<DesfechoLaunch> {
  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (atual.status !== "em_execucao" || atual.awx_job_id) return desfechoDaLinha(atual);
    const fechadas = await tx<{ id: string }[]>`
      update automation_execution
         set status = 'falhou',
             finished_at = now(),
             updated_at = now()
       where id = ${executionId}
         and status = 'em_execucao'
         and awx_job_id is null
      returning id`;
    if (fechadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha(deNovo);
    }
    await tx`
      update automation_plan
         set status = 'aprovado', updated_at = now()
       where id = ${pedido.planId}
         and status = 'em_execucao'`;
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: executionId,
        reason: codigo,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo };
  });
}

async function marcarIncerto(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  executionId: string,
): Promise<DesfechoLaunch> {
  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (atual.status !== "em_execucao" || atual.awx_job_id) return desfechoDaLinha(atual);
    const marcadas = await tx<{ id: string }[]>`
      update automation_execution
         set precheck_result = coalesce(precheck_result, '{}'::jsonb)
             || ${tx.json({ launch_resultado: "incerto" })},
             timeout_at = 'infinity',
             updated_at = now()
       where id = ${executionId}
         and status = 'em_execucao'
         and awx_job_id is null
      returning id`;
    if (marcadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha(deNovo);
    }
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "falha",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: executionId,
        reason: "launch_incerto",
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo: "launch_incerto" };
  });
}

function codigoDefinitivo(erro: unknown): string | null {
  if (!(erro instanceof AwxClientError)) return null;
  if (erro.codigo === "job_template_inexistente") return "playbook_nao_catalogado";
  if (erro.codigo === "awx_nao_configurado") return "motor_indisponivel";
  return null;
}

/**
 * Persiste a execução, faz o HTTP fora de transação e grava o desfecho
 * numa transação curta. Não atende rollback.
 */
export async function lancarExecucaoForaDaTransacao(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  deps: DependenciasLaunch = {},
): Promise<DesfechoLaunch> {
  if (pedido.compensatesExecutionId) {
    return lancarRollbackForaDaTransacao(db, escopo, ator, pedido, deps);
  }
  const awx = deps.awx ?? clienteAwx;

  const prep = await db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [plano] = await tx<PlanoRow[]>`
      select id, status, created_by, sod_policy
        from automation_plan
       where id = ${pedido.planId}
         for update`;
    if (!plano) throw new DomainError(404, "plano_nao_encontrado");
    if (plano.status !== "aprovado") throw new DomainError(409, "invalid_state_transition");
    if (exigeSegregacaoPessoas(plano.sod_policy) && pedido.executedBy === plano.created_by) {
      await recordAudit(tx, escopo, {
        action: "automation.execution.denied",
        outcome: "negado",
        actorId: ator.userId,
        targetType: "automation_plan",
        targetId: pedido.planId,
        params: {
          plan_id: pedido.planId,
          reason: "segregacao_funcoes",
          correlation_id: pedido.correlationId,
          sod_policy: plano.sod_policy,
        },
        correlationId: pedido.correlationId,
      });
      return { ok: false as const, codigo: "segregacao_funcoes" };
    }
    const [playbook] = await tx<PlaybookRow[]>`
      select id, active, awx_job_template_id
        from automation_playbook where id = ${pedido.playbookId}`;
    if (!playbook || !playbook.active) {
      const codigo = playbook ? "playbook_inativo" : "playbook_nao_catalogado";
      await recordAudit(tx, escopo, {
        action: "automation.execution.denied",
        outcome: "negado",
        actorId: ator.userId,
        targetType: "automation_playbook",
        targetId: pedido.playbookId,
        params: {
          plan_id: pedido.planId,
          reason: codigo,
          correlation_id: pedido.correlationId,
        },
        correlationId: pedido.correlationId,
      });
      return { ok: false as const, codigo };
    }
    const ponte = await resolverSegredoParaLaunch(
      tx, escopo, ator, pedido.correlationId, pedido.credentialId,
    );
    if (!ponte.ok) return { ok: false as const, codigo: ponte.motivo };
    const [exec] = await tx<{ id: string }[]>`
      insert into automation_execution
        (org_id, environment_id, plan_id, playbook_id, window_id, status,
         awx_job_id, correlation_id, requested_by, executed_by, started_at)
      values
        (${escopo.orgId}, ${escopo.environmentId}, ${pedido.planId}, ${pedido.playbookId},
         ${pedido.windowId}, ${"em_execucao"}, ${null}, ${pedido.correlationId},
         ${plano.created_by}, ${pedido.executedBy}, now())
      returning id`;
    if (!exec) throw new Error("execução não persistida");
    const planos = await tx<{ id: string }[]>`
      update automation_plan
         set status = 'em_execucao', updated_at = now()
       where id = ${pedido.planId}
         and status = 'aprovado'
      returning id`;
    if (planos.length === 0) throw new DomainError(409, "invalid_state_transition");
    return {
      ok: true as const,
      executionId: exec.id,
      templateId: playbook.awx_job_template_id,
      segredo: ponte.segredo,
    };
  });
  if (!prep.ok) return { ok: false, codigo: prep.codigo };

  try {
    await awx.assertJobTemplateExists(prep.templateId);
  } catch (erro) {
    return fecharDefinitivo(
      db,
      escopo,
      ator,
      pedido,
      prep.executionId,
      codigoDefinitivo(erro) ?? "motor_indisponivel",
    );
  }

  const audiencia =
    deps.callbackAudiencia ?? process.env.AWX_CALLBACK_CLAIM_AUDIENCE ?? "";
  if (!audiencia) {
    return fecharDefinitivo(
      db, escopo, ator, pedido, prep.executionId, "callback_audiencia_ausente",
    );
  }
  let callbackClaim: string;
  try {
    const assinador = deps.assinador ?? transitFromEnv();
    const serviceName = deps.awxLabServiceName ?? process.env.AWX_LAB_SERVICE_NAME ?? "awx-lab";
    callbackClaim = await emitirClaimAwxCallback(
      assinador,
      {
        ok: true,
        id: serviceName,
        name: serviceName,
        authorizedActions: ["awx.callback"],
      },
      {
        audiencia,
        correlationId: pedido.correlationId,
        escopo: { orgId: escopo.orgId, environmentId: escopo.environmentId },
        executionId: prep.executionId,
      },
    );
  } catch {
    return fecharDefinitivo(
      db, escopo, ator, pedido, prep.executionId, "claim_callback_indisponivel",
    );
  }

  const segredo = prep.segredo;
  let jobId: string;
  try {
    const r = await awx.launch({
      jobTemplateId: prep.templateId,
      extraVars: { ...pedido.extraVars, execution_id: prep.executionId },
      deviceSecret: { authMethod: segredo.authMethod, fields: { ...segredo.fields } },
      callbackClaim,
    });
    jobId = r.jobId;
  } catch (erro) {
    const definitivo = codigoDefinitivo(erro);
    if (definitivo) {
      return fecharDefinitivo(db, escopo, ator, pedido, prep.executionId, definitivo);
    }
    return marcarIncerto(db, escopo, ator, pedido, prep.executionId);
  }

  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${prep.executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (STATUS_TERMINAL.has(atual.status) || (atual.awx_job_id && atual.awx_job_id !== jobId)) {
      if (!atual.awx_job_id) {
        await tx`
          update automation_execution
             set awx_job_id = ${jobId}, updated_at = now()
           where id = ${atual.id}
             and awx_job_id is null`;
      }
      return desfechoDaLinha({
        ...atual,
        awx_job_id: atual.awx_job_id ?? jobId,
      });
    }
    const gravadas = await tx<{ id: string }[]>`
      update automation_execution
         set awx_job_id = ${jobId}, updated_at = now()
       where id = ${atual.id}
         and status = 'em_execucao'
         and (awx_job_id is null or awx_job_id = ${jobId})
      returning id`;
    if (gravadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${prep.executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha({
        ...deNovo,
        awx_job_id: deNovo.awx_job_id ?? jobId,
      });
    }
    await tx`
      update automation_plan
         set status = 'em_execucao', updated_at = now()
       where id = ${pedido.planId}
         and (
           status = 'em_execucao'
           or status not in (
             'reprovado', 'expirado', 'cancelado',
             'executado', 'executado_parcial', 'falhou',
             'pos_checagem_falhou', 'cancelado_execucao'
           )
         )`;
    await recordAudit(tx, escopo, {
      action: "automation.execution.started",
      outcome: "sucesso",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: prep.executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: prep.executionId,
        playbook_id: pedido.playbookId,
        window_id: pedido.windowId,
        status: "em_execucao",
        awx_job_id: jobId,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return {
      ok: true as const,
      executionId: prep.executionId,
      awxJobId: jobId,
      status: "em_execucao" as const,
    };
  });
}

async function fecharRollbackDefinitivo(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  executionId: string,
  codigo: string,
): Promise<DesfechoLaunch> {
  const originalId = pedido.compensatesExecutionId;
  if (!originalId) throw new Error("rollback sem execução de origem");
  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (atual.status !== "rollback_em_execucao" || atual.awx_job_id) return desfechoDaLinha(atual);
    const fechadas = await tx<{ id: string }[]>`
      update automation_execution
         set status = 'rollback_falhou',
             finished_at = now(),
             updated_at = now()
       where id = ${executionId}
         and status = 'rollback_em_execucao'
         and awx_job_id is null
      returning id`;
    if (fechadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha(deNovo);
    }
    await tx`
      update automation_execution
         set status = 'pos_checagem_falhou', updated_at = now()
       where id = ${originalId}
         and status = 'rollback_pendente'`;
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "negado",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: executionId,
        reason: codigo,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo };
  });
}

async function marcarRollbackIncerto(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  executionId: string,
): Promise<DesfechoLaunch> {
  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (atual.status !== "rollback_em_execucao" || atual.awx_job_id) return desfechoDaLinha(atual);
    const marcadas = await tx<{ id: string }[]>`
      update automation_execution
         set precheck_result = coalesce(precheck_result, '{}'::jsonb)
             || ${tx.json({ launch_resultado: "incerto" })},
             timeout_at = 'infinity',
             updated_at = now()
       where id = ${executionId}
         and status = 'rollback_em_execucao'
         and awx_job_id is null
      returning id`;
    if (marcadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha(deNovo);
    }
    await recordAudit(tx, escopo, {
      action: "automation.execution.denied",
      outcome: "falha",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: executionId,
        reason: "launch_incerto",
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return { ok: false, codigo: "launch_incerto" };
  });
}

/**
 * B-030 · Compensação fora da transação. Não grava rollback concluído.
 * A ida sai de pos_checagem_falhou antes do HTTP para impedir outro launch.
 * Incerteza não devolve a ida a pos_checagem_falhou.
 */
export async function lancarRollbackForaDaTransacao(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoLaunch,
  deps: DependenciasLaunch = {},
): Promise<DesfechoLaunch> {
  const originalId = pedido.compensatesExecutionId;
  if (!originalId) throw new Error("rollback sem execução de origem");
  const awx = deps.awx ?? clienteAwx;

  const prep = await db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [plano] = await tx<PlanoRow[]>`
      select id, status, created_by, sod_policy
        from automation_plan
       where id = ${pedido.planId}
         for update`;
    if (!plano) throw new DomainError(404, "plano_nao_encontrado");
    if (plano.status !== "pos_checagem_falhou") {
      throw new DomainError(409, "invalid_state_transition");
    }
    if (exigeSegregacaoPessoas(plano.sod_policy) && pedido.executedBy === plano.created_by) {
      await recordAudit(tx, escopo, {
        action: "automation.execution.denied",
        outcome: "negado",
        actorId: ator.userId,
        targetType: "automation_plan",
        targetId: pedido.planId,
        params: {
          plan_id: pedido.planId,
          reason: "segregacao_funcoes",
          correlation_id: pedido.correlationId,
          sod_policy: plano.sod_policy,
        },
        correlationId: pedido.correlationId,
      });
      return { ok: false as const, codigo: "segregacao_funcoes" };
    }
    const [playbook] = await tx<PlaybookRow[]>`
      select id, active, awx_job_template_id
        from automation_playbook where id = ${pedido.playbookId}`;
    if (!playbook || !playbook.active) {
      const codigo = playbook ? "playbook_inativo" : "playbook_nao_catalogado";
      await recordAudit(tx, escopo, {
        action: "automation.execution.denied",
        outcome: "negado",
        actorId: ator.userId,
        targetType: "automation_playbook",
        targetId: pedido.playbookId,
        params: {
          plan_id: pedido.planId,
          reason: codigo,
          correlation_id: pedido.correlationId,
        },
        correlationId: pedido.correlationId,
      });
      return { ok: false as const, codigo };
    }
    const [origem] = await tx<{ id: string; status: ExecutionStatus }[]>`
      select id, status
        from automation_execution
       where id = ${originalId}
         for update`;
    if (!origem) throw new DomainError(404, "execucao_nao_encontrada");
    if (origem.status !== "pos_checagem_falhou") {
      throw new DomainError(409, "invalid_state_transition");
    }
    const ponte = await resolverSegredoParaLaunch(
      tx, escopo, ator, pedido.correlationId, pedido.credentialId,
    );
    if (!ponte.ok) return { ok: false as const, codigo: ponte.motivo };
    const [exec] = await tx<{ id: string }[]>`
      insert into automation_execution
        (org_id, environment_id, plan_id, playbook_id, window_id, status,
         awx_job_id, correlation_id, requested_by, executed_by,
         compensates_execution_id, started_at)
      values
        (${escopo.orgId}, ${escopo.environmentId}, ${pedido.planId}, ${pedido.playbookId},
         ${pedido.windowId}, ${"rollback_em_execucao"}, ${null}, ${pedido.correlationId},
         ${plano.created_by}, ${pedido.executedBy}, ${originalId}, now())
      returning id`;
    if (!exec) throw new Error("execução não persistida");
    const idas = await tx<{ id: string }[]>`
      update automation_execution
         set status = 'rollback_pendente', updated_at = now()
       where id = ${originalId}
         and status = 'pos_checagem_falhou'
      returning id`;
    if (idas.length === 0) throw new DomainError(409, "invalid_state_transition");
    return {
      ok: true as const,
      executionId: exec.id,
      templateId: playbook.awx_job_template_id,
      segredo: ponte.segredo,
    };
  });
  if (!prep.ok) return { ok: false, codigo: prep.codigo };

  try {
    await awx.assertJobTemplateExists(prep.templateId);
  } catch (erro) {
    return fecharRollbackDefinitivo(
      db, escopo, ator, pedido, prep.executionId,
      codigoDefinitivo(erro) ?? "motor_indisponivel",
    );
  }

  const audiencia =
    deps.callbackAudiencia ?? process.env.AWX_CALLBACK_CLAIM_AUDIENCE ?? "";
  if (!audiencia) {
    return fecharRollbackDefinitivo(
      db, escopo, ator, pedido, prep.executionId, "callback_audiencia_ausente",
    );
  }
  let callbackClaim: string;
  try {
    const assinador = deps.assinador ?? transitFromEnv();
    const serviceName = deps.awxLabServiceName ?? process.env.AWX_LAB_SERVICE_NAME ?? "awx-lab";
    callbackClaim = await emitirClaimAwxCallback(
      assinador,
      {
        ok: true,
        id: serviceName,
        name: serviceName,
        authorizedActions: ["awx.callback"],
      },
      {
        audiencia,
        correlationId: pedido.correlationId,
        escopo: { orgId: escopo.orgId, environmentId: escopo.environmentId },
        executionId: prep.executionId,
      },
    );
  } catch {
    return fecharRollbackDefinitivo(
      db, escopo, ator, pedido, prep.executionId, "claim_callback_indisponivel",
    );
  }

  const segredo = prep.segredo;
  let jobId: string;
  try {
    const r = await awx.launch({
      jobTemplateId: prep.templateId,
      extraVars: { ...pedido.extraVars, execution_id: prep.executionId },
      deviceSecret: { authMethod: segredo.authMethod, fields: { ...segredo.fields } },
      callbackClaim,
    });
    jobId = r.jobId;
  } catch (erro) {
    const definitivo = codigoDefinitivo(erro);
    if (definitivo) {
      return fecharRollbackDefinitivo(
        db, escopo, ator, pedido, prep.executionId, definitivo,
      );
    }
    return marcarRollbackIncerto(db, escopo, ator, pedido, prep.executionId);
  }

  return db.begin(async (tx) => {
    await fixarEscopo(tx, escopo);
    const [atual] = await tx<LinhaExecucao[]>`
      select id, status, awx_job_id
        from automation_execution
       where id = ${prep.executionId}
         for update`;
    if (!atual) throw new DomainError(404, "execucao_nao_encontrada");
    if (
      atual.status === "rollback_concluido"
      || atual.status === "rollback_falhou"
      || STATUS_TERMINAL.has(atual.status)
      || (atual.awx_job_id && atual.awx_job_id !== jobId)
    ) {
      if (!atual.awx_job_id) {
        await tx`
          update automation_execution
             set awx_job_id = ${jobId}, updated_at = now()
           where id = ${atual.id}
             and awx_job_id is null
             and status = ${atual.status}`;
      }
      return desfechoDaLinha({ ...atual, awx_job_id: atual.awx_job_id ?? jobId });
    }
    const gravadas = await tx<{ id: string }[]>`
      update automation_execution
         set awx_job_id = ${jobId}, updated_at = now()
       where id = ${atual.id}
         and status = 'rollback_em_execucao'
         and (awx_job_id is null or awx_job_id = ${jobId})
      returning id`;
    if (gravadas.length === 0) {
      const [deNovo] = await tx<LinhaExecucao[]>`
        select id, status, awx_job_id
          from automation_execution
         where id = ${prep.executionId}`;
      if (!deNovo) throw new DomainError(404, "execucao_nao_encontrada");
      return desfechoDaLinha({ ...deNovo, awx_job_id: deNovo.awx_job_id ?? jobId });
    }
    await recordAudit(tx, escopo, {
      action: "automation.rollback.started",
      outcome: "sucesso",
      actorId: ator.userId,
      targetType: "automation_execution",
      targetId: prep.executionId,
      params: {
        plan_id: pedido.planId,
        execution_id: prep.executionId,
        compensates_execution_id: originalId,
        status: "rollback_em_execucao",
        awx_job_id: jobId,
        correlation_id: pedido.correlationId,
      },
      correlationId: pedido.correlationId,
    });
    return {
      ok: true as const,
      executionId: prep.executionId,
      awxJobId: jobId,
      status: "rollback_em_execucao" as const,
    };
  });
}
