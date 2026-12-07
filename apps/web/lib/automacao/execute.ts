import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import {
  lancarExecucaoForaDaTransacao,
  type BancoCurto,
  type DependenciasLaunch,
} from "./awx-launch.js";
import { restoreFortiNaoPodeConfirmar } from "./f2-fortios-write-binding.js";
import type { AtorLaunch } from "./awx-secret-bridge.js";
import { precheckToDomainError, resolverAlvoDispositivo, runPrecheck } from "./precheck.js";
import { livePrecheckAutorizado } from "./routeros-vlan-live-precheck.js";
import { criarLivePrecheckRunner } from "./routeros-vlan-live-precheck-runner.js";
import { isCmlIosxeVlanHwPlaybookSlug, isCmlIosXeVlanPlaybookSlug } from "./cml-iosxe-playbook-slugs.js";
import { sanitizeCmlIosXeExtraVars } from "./cml-iosxe-vlan-precheck.js";
import {
  alvoRequerSessaoEscritaF2PorBindingOuSlug,
  carregarSessaoEscritaF2Ativa,
  playbookRequerSessaoEscritaF2CmlIosxe,
} from "./f2-cml-iosxe-write-session.js";
import {
  alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug,
  carregarSessaoEscritaF2FortiosAtiva,
  playbookRequerSessaoEscritaF2Fortios,
} from "./f2-fortios-write-session.js";
import { withF2FortiosWriteBinding } from "./f2-fortios-write-binding.js";
import { withF2CmlIosxeWriteBindingAutorizado } from "./f2-cml-write-binding-auth.js";
import {
  motivoOverridePedidoExecucao,
  parametrosEfetivosDeLaunch,
} from "./f2-execucao-overrides.js";
import {
  alvoRequerSessaoEscritaSc134,
  carregarSessaoEscritaAtiva,
  resolverBindingLabAtivo,
} from "./sc134-write-session.js";
import type { AutomationPlan, ExecutionStatus } from "./types.js";
import { findActiveWindow } from "./windows.js";

/** Incremento 6 / AWX Real (T1035) — códigos próprios de laboratório/drift. */
const RAZOES_LAB = new Set([
  "alvo_nao_laboratorio",
  "awx_drift",
  "motor_indisponivel",
  "fora_do_piloto",
  "f2_cml_iosxe_sessao_obrigatoria",
  "f2_fortios_sessao_obrigatoria",
  "f2_fortios_device_divergente",
]);

async function denyExecucao(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  planId: string,
  reason: string,
  correlationId: string,
  status: number,
): Promise<never> {
  // `denied_lab` isola, na trilha, a recusa por alvo/alinhamento fora do
  // laboratório (migração 0043) — distinta da recusa genérica do Corte B.
  const action = RAZOES_LAB.has(reason)
    ? "automation.execution.denied_lab"
    : "automation.execution.denied";
  await recordAudit(tx, escopo, {
    action,
    outcome: "negado",
    actorId: ator.userId,
    targetType: "automation_plan",
    targetId: planId,
    params: {
      plan_id: planId,
      reason,
      correlation_id: correlationId,
    },
    correlationId,
  });
  throw new DomainError(status, reason);
}

export type PedidoExecutar = {
  planId: string;
  playbookId: string;
  windowId: string | null;
  parameters?: Record<string, unknown>;
};

export type ExecucaoCriada = {
  id: string;
  plan_id: string;
  playbook_id: string;
  window_id: string | null;
  status: ExecutionStatus;
  awx_job_id: string;
  correlation_id: string;
};

type Preparado = {
  pedido: {
    planId: string;
    playbookId: string;
    credentialId: string;
    windowId: string | null;
    executedBy: string;
    correlationId: string;
    extraVars: Record<string, unknown>;
  };
  precheckResult: unknown;
  pinCml: string | null;
  janelaId: string;
  consumirCmlDeviceId: string | null;
};

/**
 * T940–T942 · Orquestra janela + pré-check. O launch HTTP fica fora desta TX.
 * T1265: gate sessão SC-134 em HW **antes** do pré-check (sem I/O no box sem auth).
 */
async function executePlanNaTx(
  tx: postgres.TransactionSql,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoExecutar,
  correlationId: string,
): Promise<Preparado> {
  const janela = await findActiveWindow(tx, pedido.windowId);
  if (!janela) {
    await denyExecucao(
      tx,
      escopo,
      ator,
      pedido.planId,
      "fora_da_janela",
      correlationId,
      409,
    );
  }
  const janelaAtiva = janela!;

  // Duas execuções do mesmo plano aprovado serializam aqui. Sem o lock,
  // a segunda lê `aprovado`, o callback da primeira fecha o plano e o
  // UPDATE para `em_execucao` estoura o trigger SR-085 (HTTP 500).
  const [plan] = await tx<Pick<AutomationPlan, "id" | "status" | "plan_structured">[]>`
    select id, status, plan_structured
      from automation_plan
     where id = ${pedido.planId}
       for update`;
  if (!plan) throw new DomainError(404, "plano_nao_encontrado");
  if (plan.status !== "aprovado") {
    await denyExecucao(
      tx,
      escopo,
      ator,
      pedido.planId,
      "invalid_state_transition",
      correlationId,
      409,
    );
  }

  const target =
    typeof plan.plan_structured?.target === "string" ? plan.plan_structured.target : null;

  // Slug CML HW: negar mesmo se lab_class divergir do binding (fail-closed F2).
  const [playbookEarly] = await tx<{ slug: string }[]>`
    select slug from automation_playbook where id = ${pedido.playbookId}`;
  const slugCmlHw = isCmlIosxeVlanHwPlaybookSlug(playbookEarly?.slug);

  // T1265 / ADR-0038: negar HW sem sessão **antes** de pré-check/live (simulador OK).
  // F2 CML: exige sessão dedicada (≠ SC-134) para lab_cml_iosxe_vlan ou slug CML HW.
  // F2 Forti: lab_fortios_address_object ou slug lab-fortios-address-object.
  const alvoEarly = await resolverAlvoDispositivo(tx, pedido.planId, target);
  if (alvoEarly.status === "ambiguo") {
    await denyExecucao(
      tx,
      escopo,
      ator,
      pedido.planId,
      "dispositivo_ambiguo",
      correlationId,
      409,
    );
  }
  const deviceIdEarly = alvoEarly.status === "unico" ? alvoEarly.id : null;
  if (deviceIdEarly) {
    const classeBinding = await resolverBindingLabAtivo(tx, deviceIdEarly);
    if (classeBinding.status === "ambiguo") {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        "binding_lab_ambiguo",
        correlationId,
        409,
      );
    }
    const binding = classeBinding.status === "unico" ? classeBinding.binding : null;
    if (alvoRequerSessaoEscritaF2PorBindingOuSlug(binding, playbookEarly?.slug)) {
      const sessaoF2 = await carregarSessaoEscritaF2Ativa(tx, new Date(), deviceIdEarly);
      if (!sessaoF2) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "f2_cml_iosxe_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    if (alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug(binding, playbookEarly?.slug)) {
      const sessaoForti = await carregarSessaoEscritaF2FortiosAtiva(
        tx,
        new Date(),
        deviceIdEarly,
      );
      if (!sessaoForti) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "f2_fortios_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    if (binding && alvoRequerSessaoEscritaSc134(binding)) {
      const sessao = await carregarSessaoEscritaAtiva(tx, new Date(), deviceIdEarly);
      if (!sessao) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "sessao_escrita_nao_autorizada",
          correlationId,
          409,
        );
      }
    }
  } else if (slugCmlHw) {
    const sessaoF2 = await carregarSessaoEscritaF2Ativa(tx, new Date(), null);
    if (!sessaoF2) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        "f2_cml_iosxe_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
  } else if (playbookRequerSessaoEscritaF2Fortios(playbookEarly?.slug)) {
    // Sem device_id: carregarSessao(..., null) é fail-closed (sempre ausente).
    const sessaoForti = await carregarSessaoEscritaF2FortiosAtiva(tx, new Date(), null);
    if (!sessaoForti) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        "f2_fortios_sessao_obrigatoria",
        correlationId,
        409,
      );
    }
  }

  /**
   * Pré-check + gates pós + launch. Slug HW Forti envolve esta janela em
   * `withF2FortiosWriteBinding` (RO→WRITE→RO trap/finally): pré-check exige
   * alias WRITE; falha no bind ⇒ sem launch; restore mesmo se launch falhar.
   * Simulador (slug ≠ HW) não troca ponteiro — paridade com exigência do
   * pré-check. CML ainda usa helper só fora do execute (runbook Agente D).
   */
  let cmlWriteTemporarioAutorizado = false;
  const executarPrecheckELaunch = async (): Promise<Preparado> => {
    const liveSession = deviceIdEarly
      ? await liveSessionFromDb(tx, deviceIdEarly)
      : null;
    const pre = await runPrecheck(tx, escopo, pedido.planId, pedido.playbookId, target, {
      actorId: ator.userId,
      correlationId,
      liveSession,
      cmlWriteTemporarioAutorizado,
      ...(livePrecheckAutorizado(process.env, liveSession)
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
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        pre.codigo,
        correlationId,
        err.status,
      );
    }
    const preOk = pre as Extract<typeof pre, { ok: true }>;

    // Segunda linha T1265 / F2: se o device só resolveu no pré-check, ainda assim negar HW.
    const classePos = await resolverBindingLabAtivo(tx, preOk.deviceId);
    if (classePos.status === "ambiguo") {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        "binding_lab_ambiguo",
        correlationId,
        409,
      );
    }
    const bindingPos = classePos.status === "unico" ? classePos.binding : null;
    if (alvoRequerSessaoEscritaF2PorBindingOuSlug(bindingPos, playbookEarly?.slug)) {
      const sessaoF2Pos = await carregarSessaoEscritaF2Ativa(tx, new Date(), preOk.deviceId);
      if (!sessaoF2Pos) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "f2_cml_iosxe_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }
    if (bindingPos && alvoRequerSessaoEscritaSc134(bindingPos)) {
      const sessaoPos = await carregarSessaoEscritaAtiva(tx, new Date(), preOk.deviceId);
      if (!sessaoPos) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "sessao_escrita_nao_autorizada",
          correlationId,
          409,
        );
      }
    }
    if (alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug(bindingPos, playbookEarly?.slug)) {
      const sessaoFortiPos = await carregarSessaoEscritaF2FortiosAtiva(
        tx,
        new Date(),
        preOk.deviceId,
      );
      if (!sessaoFortiPos) {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "f2_fortios_sessao_obrigatoria",
          correlationId,
          409,
        );
      }
    }

    // HW Forti: device do pré-check deve ser o mesmo do bind (fail-closed).
    if (
      playbookRequerSessaoEscritaF2Fortios(playbookEarly?.slug)
      && deviceIdEarly
      && preOk.deviceId !== deviceIdEarly
    ) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        "f2_fortios_device_divergente",
        correlationId,
        409,
      );
    }

    // Intento vem do plano já aprovado e pré-checado. O pedido só pode
    // acrescentar o pin SSH (CML) ou fortios_tls_validate true (Forti HW).
    // `target` HTTPS = endereço de gestão resolvido no pré-check — nunca o
    // rótulo lógico do inventário (ex. nome do device), senão o playbook HW
    // tenta DNS inexistente. Lab self-signed: routeros_tls_validate=false.
    const planParams =
      plan.plan_structured &&
      typeof plan.plan_structured === "object" &&
      plan.plan_structured.parameters &&
      typeof plan.plan_structured.parameters === "object"
        ? (plan.plan_structured.parameters as Record<string, unknown>)
        : {};
    let knownHostFingerprint: string | null = null;
    if (
      pedido.parameters
      && "ssh_known_host_entry" in pedido.parameters
      && preOk.deviceId
    ) {
      const [pin] = await tx<{ known_host_fingerprint: string | null }[]>`
        select known_host_fingerprint
          from device
         where id = ${preOk.deviceId}
         limit 1`;
      knownHostFingerprint = pin?.known_host_fingerprint ?? null;
    }
    const override = motivoOverridePedidoExecucao({
      slug: playbookEarly?.slug,
      ...(pedido.parameters !== undefined ? { parameters: pedido.parameters } : {}),
      planParameters: planParams,
      knownHostFingerprint,
    });
    if (override) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
        override,
        correlationId,
        409,
      );
    }
    const extraVarsRaw: Record<string, unknown> = {
      ...parametrosEfetivosDeLaunch({
        slug: playbookEarly?.slug,
        planParameters: planParams,
        pedido: pedido.parameters,
      }),
      target: preOk.managementAddress,
      device_id: preOk.deviceId,
      routeros_tls_validate: false,
    };
    // T1392: playbooks CML nunca recebem extra_var `name` (reservado Ansible).
    const extraVars = isCmlIosXeVlanPlaybookSlug(playbookEarly?.slug)
      ? sanitizeCmlIosXeExtraVars(extraVarsRaw)
      : extraVarsRaw;
    const pinCml =
      typeof extraVars.ssh_known_host_entry === "string"
        ? extraVars.ssh_known_host_entry
        : null;

    return {
      pedido: {
        planId: pedido.planId,
        playbookId: pedido.playbookId,
        credentialId: preOk.credentialId,
        windowId: janelaAtiva.id,
        executedBy: ator.userId,
        correlationId,
        extraVars,
      },
      precheckResult: preOk.precheckResult,
      pinCml,
      janelaId: janelaAtiva.id,
      consumirCmlDeviceId: null,
    };
  };

  // SC-CML-IOSXE-W: bind só depois da sessão; pré-check interno vê WRITE temporário.
  if (playbookRequerSessaoEscritaF2CmlIosxe(playbookEarly?.slug)) {
    if (!deviceIdEarly) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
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
      deviceIdEarly!,
      "execute",
      async () => {
        cmlWriteTemporarioAutorizado = true;
        try {
          return await executarPrecheckELaunch();
        } finally {
          cmlWriteTemporarioAutorizado = false;
        }
      },
      { adiarConsumoExecute: true },
    );
    return { ...prep, consumirCmlDeviceId: deviceIdEarly };
  }

  // SC-FTG-W HW: bind WRITE temporário antes do pré-check/launch (fail-closed).
  if (playbookRequerSessaoEscritaF2Fortios(playbookEarly?.slug)) {
    if (!deviceIdEarly) {
      await denyExecucao(
        tx,
        escopo,
        ator,
        pedido.planId,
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
      deviceIdEarly!,
      async () => executarPrecheckELaunch(),
    ).catch(async (err: unknown) => {
      if (err instanceof DomainError && err.code === "credencial_write_ausente") {
        await denyExecucao(
          tx,
          escopo,
          ator,
          pedido.planId,
          "f2_fortios_write_ausente",
          correlationId,
          409,
        );
      }
      throw err;
    });
  }

  return executarPrecheckELaunch();
}

async function fixarEscopoExec(tx: postgres.TransactionSql, escopo: Scope): Promise<void> {
  await tx`select set_config('app.current_org', ${escopo.orgId}, true),
                  set_config('app.current_env', ${escopo.environmentId}, true)`;
}

/**
 * B-030 · Identidade já resolvida. Cada fase abre transação curta;
 * o HTTP de launch corre entre elas.
 */
export async function executePlan(
  db: BancoCurto,
  escopo: Scope,
  ator: AtorLaunch,
  pedido: PedidoExecutar,
  correlationId: string,
  deps: DependenciasLaunch = {},
): Promise<ExecucaoCriada> {
  const fase = await db.begin(async (tx) => {
    await fixarEscopoExec(tx, escopo);
    try {
      return { ok: true as const, prep: await executePlanNaTx(tx, escopo, ator, pedido, correlationId) };
    } catch (err) {
      if (err instanceof DomainError && !restoreFortiNaoPodeConfirmar(err)) {
        return { ok: false as const, err };
      }
      throw err;
    }
  });
  if (!fase.ok) throw fase.err;

  const desfecho = await lancarExecucaoForaDaTransacao(
    db,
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

  await db.begin(async (tx) => {
    await fixarEscopoExec(tx, escopo);
    await tx`
      update automation_execution
         set precheck_result = ${tx.json(fase.prep.precheckResult as postgres.JSONValue)},
             cml_ssh_known_host_entry = ${fase.prep.pinCml},
             updated_at = now()
       where id = ${desfecho.executionId}
         and status = 'em_execucao'`;
    if (fase.prep.consumirCmlDeviceId) {
      await tx`
        update automation_f2_cml_iosxe_write_session
           set execute_binding_consumed = true
         where device_id = ${fase.prep.consumirCmlDeviceId}::uuid
           and status = 'ativa'
           and execute_binding_consumed = false`;
    }
  });

  return {
    id: desfecho.executionId,
    plan_id: pedido.planId,
    playbook_id: pedido.playbookId,
    window_id: fase.prep.janelaId,
    status: desfecho.status,
    awx_job_id: desfecho.awxJobId,
    correlation_id: correlationId,
  };
}

/** Deriva flag live a partir da sessão DB (nunca cookie/header). */
async function liveSessionFromDb(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<{ sc134_write_authorized: boolean } | null> {
  const sessao = await carregarSessaoEscritaAtiva(tx, new Date(), deviceId);
  if (!sessao) return { sc134_write_authorized: false };
  return { sc134_write_authorized: true };
}
