import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import {
  lancarRollbackForaDaTransacao,
  type BancoCurto,
  type DependenciasLaunch,
} from "./awx-launch.js";
import { restoreFortiNaoPodeConfirmar } from "./f2-fortios-write-binding.js";
import type { AtorLaunch } from "./awx-secret-bridge.js";
import { precheckToDomainError, resolverAlvoDispositivo, runPrecheck } from "./precheck.js";
import { livePrecheckAutorizado } from "./routeros-vlan-live-precheck.js";
import { criarLivePrecheckRunner } from "./routeros-vlan-live-precheck-runner.js";
import { isRouterOsVlanHwPlaybookSlug } from "./routeros-playbook-slugs.js";
import { isCmlIosxeVlanHwPlaybookSlug, isCmlIosXeVlanPlaybookSlug } from "./cml-iosxe-playbook-slugs.js";
import { sanitizeCmlIosXeExtraVars } from "./cml-iosxe-vlan-precheck.js";
import {
  alvoRequerSessaoEscritaF2,
  carregarSessaoEscritaF2Ativa,
  playbookRequerSessaoEscritaF2CmlIosxe,
} from "./f2-cml-iosxe-write-session.js";
import {
  alvoRequerSessaoEscritaF2Fortios,
  carregarSessaoEscritaF2FortiosAtiva,
  playbookRequerSessaoEscritaF2Fortios,
} from "./f2-fortios-write-session.js";
import { withF2FortiosWriteBinding } from "./f2-fortios-write-binding.js";
import { motivoOverridePedidoExecucao, pinSshParaRollbackCml } from "./f2-execucao-overrides.js";
import { withF2CmlIosxeWriteBindingAutorizado } from "./f2-cml-write-binding-auth.js";
import {
  alvoRequerSessaoEscritaSc134,
  carregarSessaoEscritaAtiva,
  resolverBindingLabAtivo,
} from "./sc134-write-session.js";
import type { ExecutionStatus } from "./types.js";
import { findActiveWindow } from "./windows.js";

export type RollbackCriado = {
  id: string;
  plan_id: string;
  playbook_id: string;
  window_id: string | null;
  status: ExecutionStatus;
  awx_job_id: string;
  correlation_id: string;
  compensates_execution_id: string;
};

export type OpcoesRollback = {
  /** D-5-B-03 exceção: rollback automático pós pos_checagem_falhou. */
  skipWindow?: boolean;
  motivo?: string;
  /** Disparo interno pós-callback AWX (sem actor humano na trilha RBAC). */
  automatico?: boolean;
};

type ExecOriginal = {
  id: string;
  plan_id: string;
  playbook_id: string;
  window_id: string | null;
  status: ExecutionStatus;
  correlation_id: string;
  requested_by: string;
  executed_by: string;
};

type PlaybookOrigem = {
  id: string;
  active: boolean;
  rollback_declared: boolean;
  rollback_mode: "automatico" | "humano";
  /** Compensação catalogada (T1225) — nunca reutilizar o playbook de ida. */
  rollback_playbook_id: string | null;
  slug: string | null;
};

type PlaybookCompensacao = {
  id: string;
  active: boolean;
  slug: string | null;
};

async function denyRollback(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string | null,
  executionId: string,
  planId: string,
  reason: string,
  correlationId: string,
  status: number,
): Promise<never> {
  await recordAudit(tx, escopo, {
    action: "automation.execution.denied",
    outcome: "negado",
    actorId,
    targetType: "automation_execution",
    targetId: executionId,
    params: {
      execution_id: executionId,
      plan_id: planId,
      reason,
      correlation_id: correlationId,
    },
    correlationId,
  });
  throw new DomainError(status, reason);
}

type PreparadoRollback = {
  pedido: {
    planId: string;
    playbookId: string;
    credentialId: string;
    windowId: string | null;
    executedBy: string;
    correlationId: string;
    extraVars: Record<string, unknown>;
    compensatesExecutionId: string;
  };
  consumirCmlDeviceId: string | null;
};

/**
 * T960 · Guardas e pré-check da compensação. O HTTP fica fora desta TX.
 * Humano: exige janela ativa. Automático: `skipWindow` furta janela (D-5-B-03).
 */
async function dispararRollbackNaTx(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  executionId: string,
  correlationId: string,
  opcoes: OpcoesRollback,
): Promise<PreparadoRollback> {
  // Duas compensações da mesma execução serializam aqui. O lock do plano
  // não basta: no rollback ele permanece pos_checagem_falhou.
  const [original] = await tx<ExecOriginal[]>`
    select id, plan_id, playbook_id, window_id, status, correlation_id,
           requested_by, executed_by
      from automation_execution
     where id = ${executionId}
       for update`;
  if (!original) throw new DomainError(404, "execucao_nao_encontrada");

  if (original.status !== "pos_checagem_falhou") {
    throw new DomainError(409, "invalid_state_transition");
  }

  const [playbook] = await tx<PlaybookOrigem[]>`
    select id, active, rollback_declared, rollback_mode, rollback_playbook_id, slug
      from automation_playbook
     where id = ${original.playbook_id}`;
  if (!playbook?.active) {
    throw new DomainError(409, playbook ? "playbook_inativo" : "playbook_nao_catalogado");
  }
  if (!playbook.rollback_declared || !playbook.rollback_playbook_id) {
    throw new DomainError(409, "rollback_indisponivel");
  }

  const rollbackPlaybookId = playbook.rollback_playbook_id;
  const [compensacao] = await tx<PlaybookCompensacao[]>`
    select id, active, slug
      from automation_playbook
     where id = ${rollbackPlaybookId}`;
  if (!compensacao) {
    throw new DomainError(409, "playbook_nao_catalogado");
  }
  if (!compensacao.active) {
    throw new DomainError(409, "playbook_inativo");
  }

  let windowId: string | null = null;
  if (!opcoes.skipWindow) {
    const janela = await findActiveWindow(tx, original.window_id);
    if (!janela) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "fora_da_janela",
        correlationId,
        409,
      );
    }
    windowId = janela!.id;
  }

  const [plan] = await tx<{
    plan_structured: { target?: string; parameters?: Record<string, unknown> } | null;
  }[]>`
    select plan_structured from automation_plan where id = ${original.plan_id}`;
  const target =
    typeof plan?.plan_structured?.target === "string" ? plan.plan_structured.target : null;

  // T1265: gate HW antes do pré-check no rollback (mesmo predicado do execute).
  const alvoRb = await resolverAlvoDispositivo(tx, original.plan_id, target);
  if (alvoRb.status === "ambiguo") {
    await denyRollback(
      tx,
      escopo,
      opcoes.automatico ? null : ator.userId,
      executionId,
      original.plan_id,
      "dispositivo_ambiguo",
      correlationId,
      409,
    );
  }
  const deviceIdRb = alvoRb.status === "unico" ? alvoRb.id : null;
  // T1283: auto-rollback só simulador — nunca RB5009 HW (slug ou binding).
  if (opcoes.automatico) {
    const classeAuto = deviceIdRb
      ? await resolverBindingLabAtivo(tx, deviceIdRb)
      : { status: "ausente" as const };
    if (classeAuto.status === "ambiguo") {
      await denyRollback(
        tx,
        escopo,
        null,
        executionId,
        original.plan_id,
        "binding_lab_ambiguo",
        correlationId,
        409,
      );
    }
    const bindingAuto = classeAuto.status === "unico" ? classeAuto.binding : null;
    const hwPorBinding =
      Boolean(
        bindingAuto
        && (alvoRequerSessaoEscritaSc134(bindingAuto)
          || alvoRequerSessaoEscritaF2(bindingAuto)
          || alvoRequerSessaoEscritaF2Fortios(bindingAuto)),
      );
    const hwPorSlug =
      isRouterOsVlanHwPlaybookSlug(playbook.slug)
      || isRouterOsVlanHwPlaybookSlug(compensacao.slug)
      || isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
      || isCmlIosxeVlanHwPlaybookSlug(compensacao.slug)
      || playbookRequerSessaoEscritaF2Fortios(playbook.slug)
      || playbookRequerSessaoEscritaF2Fortios(compensacao.slug);
    if (hwPorBinding || hwPorSlug) {
      await denyRollback(
        tx,
        escopo,
        null,
        executionId,
        original.plan_id,
        "rollback_automatico_hw_proibido",
        correlationId,
        409,
      );
    }
  }

  if (deviceIdRb) {
    const classeEarly = await resolverBindingLabAtivo(tx, deviceIdRb);
    if (classeEarly.status === "ambiguo") {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "binding_lab_ambiguo",
        correlationId,
        409,
      );
    }
    const bindingEarly = classeEarly.status === "unico" ? classeEarly.binding : null;
    const requerF2Early =
      Boolean(bindingEarly && alvoRequerSessaoEscritaF2(bindingEarly))
      || isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
      || isCmlIosxeVlanHwPlaybookSlug(compensacao.slug);
    if (requerF2Early) {
      const sessaoF2Early = await carregarSessaoEscritaF2Ativa(tx, new Date(), deviceIdRb);
      if (!sessaoF2Early) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "f2_cml_iosxe_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    const requerF2FortiEarly =
      Boolean(bindingEarly && alvoRequerSessaoEscritaF2Fortios(bindingEarly))
      || playbookRequerSessaoEscritaF2Fortios(playbook.slug)
      || playbookRequerSessaoEscritaF2Fortios(compensacao.slug);
    if (requerF2FortiEarly) {
      const sessaoFortiEarly = await carregarSessaoEscritaF2FortiosAtiva(
        tx,
        new Date(),
        deviceIdRb,
      );
      if (!sessaoFortiEarly) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "f2_fortios_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    if (bindingEarly && alvoRequerSessaoEscritaSc134(bindingEarly)) {
      const sessaoEarly = await carregarSessaoEscritaAtiva(tx, new Date(), deviceIdRb);
      if (!sessaoEarly) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "sessao_escrita_nao_autorizada",
          correlationId,
          409,
        );
      }
    }
  } else if (
    isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
    || isCmlIosxeVlanHwPlaybookSlug(compensacao.slug)
  ) {
    const sessaoF2 = await carregarSessaoEscritaF2Ativa(tx, new Date(), null);
    if (!sessaoF2) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "f2_cml_iosxe_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
  } else if (
    playbookRequerSessaoEscritaF2Fortios(playbook.slug)
    || playbookRequerSessaoEscritaF2Fortios(compensacao.slug)
  ) {
    const sessaoForti = await carregarSessaoEscritaF2FortiosAtiva(tx, new Date(), null);
    if (!sessaoForti) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "f2_fortios_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
  }

  /**
   * Pré-check + gates pós + launch da compensação. Slug HW Forti (ida ou
   * rollback catalogado) envolve esta janela em `withF2FortiosWriteBinding`
   * (RO→WRITE→RO trap/finally) — paridade com execute. Simulador não troca
   * ponteiro. Auto-rollback HW já foi negado acima (T1283).
   */
  let cmlWriteTemporarioAutorizado = false;
  const executarPrecheckELaunchRollback = async (): Promise<PreparadoRollback> => {
    // T1225: pré-check e launch usam o playbook de compensação catalogado.
    const liveSessionRb = deviceIdRb
      ? {
          sc134_write_authorized: Boolean(
            await carregarSessaoEscritaAtiva(tx, new Date(), deviceIdRb),
          ),
        }
      : null;
    const pre = await runPrecheck(tx, escopo, original.plan_id, rollbackPlaybookId, target, {
      actorId: opcoes.automatico ? null : ator.userId,
      correlationId,
      liveSession: liveSessionRb,
      cmlWriteTemporarioAutorizado,
      // Compensação não herda bloqueio Batfish da ida.
      skipBatfishGate: true,
      ...(livePrecheckAutorizado(process.env, liveSessionRb)
        ? {
            livePrecheck: criarLivePrecheckRunner({
              tx,
              escopo,
              ator,
              correlationId,
            }),
          }
        : {}),
    });
    if (!pre.ok) {
      const err = precheckToDomainError(pre.codigo);
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        pre.codigo,
        correlationId,
        err.status,
      );
    }
    const preOk = pre as Extract<typeof pre, { ok: true }>;

    const classeRb = await resolverBindingLabAtivo(tx, preOk.deviceId);
    if (classeRb.status === "ambiguo") {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "binding_lab_ambiguo",
        correlationId,
        409,
      );
    }
    const bindingRb = classeRb.status === "unico" ? classeRb.binding : null;
    const requerF2Pos =
      Boolean(bindingRb && alvoRequerSessaoEscritaF2(bindingRb))
      || isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
      || isCmlIosxeVlanHwPlaybookSlug(compensacao.slug);
    if (requerF2Pos) {
      const sessaoF2Rb = await carregarSessaoEscritaF2Ativa(tx, new Date(), preOk.deviceId);
      if (!sessaoF2Rb) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "f2_cml_iosxe_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    const requerF2FortiPos =
      Boolean(bindingRb && alvoRequerSessaoEscritaF2Fortios(bindingRb))
      || playbookRequerSessaoEscritaF2Fortios(playbook.slug)
      || playbookRequerSessaoEscritaF2Fortios(compensacao.slug);
    if (requerF2FortiPos) {
      const sessaoFortiRb = await carregarSessaoEscritaF2FortiosAtiva(
        tx,
        new Date(),
        preOk.deviceId,
      );
      if (!sessaoFortiRb) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "f2_fortios_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    if (bindingRb && alvoRequerSessaoEscritaSc134(bindingRb)) {
      const sessaoRb = await carregarSessaoEscritaAtiva(tx, new Date(), preOk.deviceId);
      if (!sessaoRb) {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "sessao_escrita_nao_autorizada",
          correlationId,
          409,
        );
      }
    }

    // HW Forti: device do pré-check deve ser o mesmo do bind (fail-closed).
    if (
      (playbookRequerSessaoEscritaF2Fortios(playbook.slug)
        || playbookRequerSessaoEscritaF2Fortios(compensacao.slug))
      && deviceIdRb
      && preOk.deviceId !== deviceIdRb
    ) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "f2_fortios_device_divergente",
        correlationId,
        409,
      );
    }

    const planParams =
      plan?.plan_structured?.parameters && typeof plan.plan_structured.parameters === "object"
        ? plan.plan_structured.parameters
        : {};
    const exigePinCml =
      isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
      || isCmlIosxeVlanHwPlaybookSlug(compensacao.slug);
    let entradaSsh: string | undefined;
    if (exigePinCml) {
      const [gravada] = await tx<{ cml_ssh_known_host_entry: string | null }[]>`
        select cml_ssh_known_host_entry
          from automation_execution
         where id = ${original.id}`;
      const [fp] = preOk.deviceId
        ? await tx<{ known_host_fingerprint: string | null }[]>`
            select known_host_fingerprint
              from device
             where id = ${preOk.deviceId}
             limit 1`
        : [];
      const pin = pinSshParaRollbackCml({
        exige: true,
        entradaGravada: gravada?.cml_ssh_known_host_entry,
        knownHostFingerprint: fp?.known_host_fingerprint,
      });
      if (pin.status !== "ok") {
        await denyRollback(
          tx,
          escopo,
          opcoes.automatico ? null : ator.userId,
          executionId,
          original.plan_id,
          "ssh_known_host_divergente",
          correlationId,
          409,
        );
      } else {
        entradaSsh = pin.entry;
      }
    }
    const overrideTls = motivoOverridePedidoExecucao({
      slug: playbookRequerSessaoEscritaF2Fortios(compensacao.slug)
        ? compensacao.slug
        : playbook.slug,
      planParameters: planParams,
    });
    if (overrideTls === "fortios_tls_validate_desligado") {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        overrideTls,
        correlationId,
        409,
      );
    }
    const extraVarsRaw: Record<string, unknown> = {
      ...planParams,
      state: "absent",
      target: preOk.managementAddress,
      device_id: preOk.deviceId,
      compensates_execution_id: original.id,
      rollback: true,
      routeros_tls_validate: false,
      ...(entradaSsh !== undefined ? { ssh_known_host_entry: entradaSsh } : {}),
    };
    const extraVars =
      isCmlIosXeVlanPlaybookSlug(compensacao.slug) || isCmlIosXeVlanPlaybookSlug(playbook.slug)
        ? sanitizeCmlIosXeExtraVars(extraVarsRaw)
        : extraVarsRaw;

    return {
      pedido: {
        planId: original.plan_id,
        playbookId: rollbackPlaybookId,
        credentialId: preOk.credentialId,
        windowId,
        executedBy: ator.userId,
        correlationId,
        extraVars,
        compensatesExecutionId: original.id,
      },
      consumirCmlDeviceId: null,
    };
  };

  // SC-FTG-W HW: bind WRITE temporário antes do pré-check/launch (fail-closed).
  const requerBindFortiHw =
    playbookRequerSessaoEscritaF2Fortios(playbook.slug)
    || playbookRequerSessaoEscritaF2Fortios(compensacao.slug);
  if (requerBindFortiHw) {
    if (!deviceIdRb) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "f2_fortios_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
    return withF2FortiosWriteBinding(
      tx,
      escopo,
      ator.userId,
      correlationId,
      deviceIdRb!,
      async () => executarPrecheckELaunchRollback(),
    );
  }

  const requerBindCmlHw =
    playbookRequerSessaoEscritaF2CmlIosxe(playbook.slug)
    || playbookRequerSessaoEscritaF2CmlIosxe(compensacao.slug);
  if (requerBindCmlHw) {
    if (!deviceIdRb) {
      await denyRollback(
        tx,
        escopo,
        opcoes.automatico ? null : ator.userId,
        executionId,
        original.plan_id,
        "f2_cml_iosxe_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
    const prep = await withF2CmlIosxeWriteBindingAutorizado(
      tx,
      escopo,
      ator.userId,
      correlationId,
      deviceIdRb!,
      "rollback",
      async () => {
        cmlWriteTemporarioAutorizado = true;
        try {
          return await executarPrecheckELaunchRollback();
        } finally {
          cmlWriteTemporarioAutorizado = false;
        }
      },
      { adiarConsumoRollback: true },
    );
    return { ...prep, consumirCmlDeviceId: deviceIdRb };
  }

  return executarPrecheckELaunchRollback();
}

function abrir(db: BancoCurto | postgres.TransactionSql): BancoCurto {
  if (typeof (db as BancoCurto).begin === "function") return db as BancoCurto;
  const tx = db as postgres.TransactionSql;
  return { begin: (fn) => fn(tx) };
}

/**
 * B-030 · Rollback com transações curtas. O HTTP de launch fica entre elas.
 */
export async function dispararRollback(
  db: BancoCurto | postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  executionId: string,
  correlationId: string,
  deps: DependenciasLaunch = {},
  opcoes: OpcoesRollback = {},
): Promise<RollbackCriado> {
  const banco = abrir(db);
  const fase = await banco.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                    set_config('app.current_env', ${escopo.environmentId}, true)`;
    try {
      return {
        ok: true as const,
        prep: await dispararRollbackNaTx(tx, escopo, ator, executionId, correlationId, opcoes),
      };
    } catch (err) {
      if (err instanceof DomainError && !restoreFortiNaoPodeConfirmar(err)) {
        return { ok: false as const, err };
      }
      throw err;
    }
  });
  if (!fase.ok) throw fase.err;

  const desfecho = await lancarRollbackForaDaTransacao(
    banco,
    escopo,
    ator,
    fase.prep.pedido,
    deps,
  );
  if (!desfecho.ok) {
    if (desfecho.codigo === "segregacao_funcoes") {
      throw new DomainError(403, "segregacao_funcoes");
    }
    throw new DomainError(409, desfecho.codigo);
  }

  await banco.begin(async (tx) => {
    await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                    set_config('app.current_env', ${escopo.environmentId}, true)`;
    if (!opcoes.automatico) {
      await recordAudit(tx, escopo, {
        action: "automation.execution.rollback",
        outcome: "sucesso",
        actorId: ator.userId,
        targetType: "automation_execution",
        targetId: desfecho.executionId,
        params: {
          execution_id: desfecho.executionId,
          plan_id: fase.prep.pedido.planId,
          compensates_execution_id: executionId,
          status: desfecho.status,
          awx_job_id: desfecho.awxJobId,
          reason: opcoes.motivo?.slice(0, 200) ?? null,
          correlation_id: correlationId,
        },
        correlationId,
      });
    }
    if (fase.prep.consumirCmlDeviceId && desfecho.status === "rollback_em_execucao") {
      await tx`
        update automation_f2_cml_iosxe_write_session
           set rollback_binding_consumed = true
         where device_id = ${fase.prep.consumirCmlDeviceId}::uuid
           and status = 'ativa'
           and rollback_binding_consumed = false`;
    }
  });

  return {
    id: desfecho.executionId,
    plan_id: fase.prep.pedido.planId,
    playbook_id: fase.prep.pedido.playbookId,
    window_id: fase.prep.pedido.windowId,
    status: desfecho.status,
    awx_job_id: desfecho.awxJobId,
    correlation_id: correlationId,
    compensates_execution_id: executionId,
  };
}
