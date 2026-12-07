/**
 * Estados honestos de readiness F2 FortiGate — prep / governança.
 * Operação tipada: `address_object` (PREPARED).
 * Não autoriza escrita, launch AWX nem exibição de segredo/fingerprint completo.
 * Não altera policy, NAT, rota, interface nem VDOM.
 * UX D3: PRECHECK_* (hash / vault / sessão) e correlatos do pré-voo live.
 */

import {
  F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  F2_FORTIOS_ADDRESS_OBJECT_PREPARED,
  F2_FORTIOS_ALIAS_RO,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
  F2_FORTIOS_EXECUTION_VERDICT,
  F2_FORTIOS_GATE_ID,
  F2_FORTIOS_OPERATION_PREPARED,
  type F2FortiosPrepVerdict,
  avaliarExecucaoF2Fortios,
  avaliarPrepF2Fortios,
  operacaoF2FortiosDefinida,
  type F2FortiosPrepInput,
} from "@/lib/automacao/f2-fortios-prep.js";
import {
  F2_FORTIOS_LIVE_BLOCK_CODES,
  avaliarDevReadinessF2Fortios,
  avaliarPreRequisitosLiveF2Fortios,
  type F2FortiosLiveBlockCode,
  type F2FortiosLivePrereqInput,
  type F2FortiosLivePrereqResult,
} from "@/lib/automacao/f2-fortios-live-prerequisites.js";
import {
  LIVE_BLOCK_PARA_CAMPANHA,
  MENSAGEM_LAB_READINESS_CAMPAIGN,
  ROTULO_LAB_READINESS_CAMPAIGN,
  SC_FTG_W_UX_CODIGOS_OBRIGATORIOS,
  campaignStateDeCodigoScFtgW,
  campaignStateDeLiveBlock,
  inventarioScFtgWUxCompleto,
  mensagemCampanhaDeCodigoScFtgW,
  mensagemCampanhaDeLiveBlock,
  mensagemCampanhaDevVsLive,
  type LabReadinessCampaignState,
} from "@/lib/devices/lab-readiness-campaign-copy.js";

export {
  F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC,
  F2_FORTIOS_ADDRESS_OBJECT_PREPARED,
  F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
  F2_FORTIOS_EXECUTION_VERDICT,
  F2_FORTIOS_OPERATION_PREPARED,
  avaliarExecucaoF2Fortios,
  avaliarPreRequisitosLiveF2Fortios,
  avaliarDevReadinessF2Fortios,
};

export type { F2FortiosLiveBlockCode, F2FortiosLivePrereqInput, F2FortiosLivePrereqResult };

export {
  SC_FTG_W_UX_CODIGOS_OBRIGATORIOS,
  campaignStateDeCodigoScFtgW,
  inventarioScFtgWUxCompleto,
  mensagemCampanhaDeCodigoScFtgW,
};

/** Códigos PRECHECK_* com copy dedicada de campanha (D3). */
export const F2_FORTIOS_PRECHECK_UX_CODES = [
  "PRECHECK_PLAYBOOK_HASH_DIVERGE",
  "PRECHECK_RO_VAULT_UNAVAILABLE",
  "PRECHECK_SESSION_EXPIRED",
  "PRECHECK_HOST_IDENTITY_DRIFT",
  "PRECHECK_OBJECT_CONFLICT",
  "PRECHECK_CONNECTIVITY_FAIL",
] as const satisfies readonly F2FortiosLiveBlockCode[];

/** True se todo código live do inventário tem estado de campanha. */
export function inventarioLiveBlockTemCopyCampanha(): boolean {
  return F2_FORTIOS_LIVE_BLOCK_CODES.every(
    (c) => LIVE_BLOCK_PARA_CAMPANHA[c] != null,
  );
}

/** Estado de campanha a partir do código live (null se sem bloqueio). */
export function estadoCampanhaLiveBlockF2Fortios(
  code: F2FortiosLiveBlockCode | null | undefined,
): LabReadinessCampaignState | null {
  return campaignStateDeLiveBlock(code);
}

/**
 * Copy campanha a partir do código live (vault / SoD / janela / PRECHECK_*).
 * Sempre honesta para códigos do inventário — nunca inventa GO.
 */
export function mensagemUxLiveBlockF2Fortios(
  code: F2FortiosLiveBlockCode | null | undefined,
): string | null {
  return mensagemCampanhaDeLiveBlock(code);
}

export function rotuloCampanhaLiveBlockF2Fortios(
  code: F2FortiosLiveBlockCode | null | undefined,
): string | null {
  const estado = campaignStateDeLiveBlock(code);
  return estado ? ROTULO_LAB_READINESS_CAMPAIGN[estado] : null;
}

/** Mensagem primária dev vs live para o painel F2. */
export function mensagemUxDevVsLiveF2Fortios(opts: {
  devSimReady: boolean;
  liveBlockCode: F2FortiosLiveBlockCode | null | undefined;
}): {
  rotulo: string;
  mensagem: string;
  liveBloqueada: boolean;
  campanhaEstado: LabReadinessCampaignState | null;
} {
  const liveBloqueada =
    opts.liveBlockCode != null && opts.liveBlockCode.length > 0;
  if (liveBloqueada) {
    const campanhaEstado = campaignStateDeLiveBlock(opts.liveBlockCode);
    const campanha = mensagemCampanhaDeLiveBlock(opts.liveBlockCode);
    return {
      rotulo:
        rotuloCampanhaLiveBlockF2Fortios(opts.liveBlockCode) ??
        "Pré-voo live bloqueado",
      mensagem: campanha ?? MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA,
      liveBloqueada: true,
      campanhaEstado,
    };
  }
  if (!opts.devSimReady) {
    const dv = mensagemCampanhaDevVsLive({
      devReady: false,
      liveGo: false,
    });
    return {
      rotulo: dv.rotulo,
      mensagem: dv.mensagem,
      liveBloqueada: false,
      campanhaEstado: dv.primary,
    };
  }
  const dv = mensagemCampanhaDevVsLive({
    devReady: true,
    liveGo: true,
  });
  return {
    rotulo: dv.rotulo,
    mensagem: `${MENSAGEM_F2_FORTIOS_LIVE_GO} ${MENSAGEM_LAB_READINESS_CAMPAIGN.ready_for_development}`,
    liveBloqueada: false,
    campanhaEstado: "ready_for_real_session",
  };
}

export const F2_FORTIOS_READYNESS_STATES = [
  "f1_ro_complete",
  "f2_not_started",
  "awaiting_write_alias",
  "awaiting_f2_session",
  "awaiting_operation_definition",
  "ready_for_f2_precheck",
  "blocked_by_policy",
] as const;

export type F2FortiosReadinessState = (typeof F2_FORTIOS_READYNESS_STATES)[number];

export const ROTULO_F2_FORTIOS_READYNESS: Readonly<
  Record<F2FortiosReadinessState, string>
> = {
  f1_ro_complete: "F1 RO concluída (SC-FTG-R)",
  f2_not_started: "F2 não iniciada",
  awaiting_write_alias: "Alias WRITE pendente",
  awaiting_f2_session: "Sessão F2 pendente",
  awaiting_operation_definition: "Operação F2 ainda não definida",
  ready_for_f2_precheck: "Pronto para pré-check F2 (sem mutação)",
  blocked_by_policy: "Bloqueado por política",
};

export const ACAO_SUGERIDA_F2_FORTIOS: Readonly<
  Record<F2FortiosReadinessState, string>
> = {
  f1_ro_complete:
    "Leitura RO ok. Operação address_object preparada — falta alias WRITE e sessão dedicada.",
  f2_not_started:
    "Não dispare escrita: complete a governança F2 (WRITE + sessão). Sem botão de execução real.",
  awaiting_write_alias:
    "Operação address_object PREPARED. Crie o alias WRITE no cofre via UI (valor nunca nesta tela). Veredito PENDING_WRITE_CREDENTIAL. Não altera policy, NAT, rota, interface nem VDOM.",
  awaiting_f2_session:
    "Abra sessão F2 Forti server-side somente após WRITE e decisão humana dos params do objeto. Sem sessão não há READY_FOR_EXECUTION.",
  awaiting_operation_definition:
    "Defina a operação lab (tipo + alvos) sem inventar VDOM/interfaces/endereços. Nunca READY_FOR_EXECUTION com operação desconhecida.",
  ready_for_f2_precheck:
    "PRECHECK_READY: gates técnicos verdes — ainda sem AWX mutador nem execução real (exige alias WRITE + sessão).",
  blocked_by_policy:
    "Não contorne: revise RBAC, HI, F1 ou decisão de segurança.",
};

export const MENSAGEM_F2_FORTIOS_SEM_SEGREDO =
  "F2 FortiGate: nenhum token, fingerprint completo ou endpoint sensível é exibido neste painel.";

/** Loading — prep/governança em atualização (sem mutação). */
export const MENSAGEM_F2_FORTIOS_CARREGANDO =
  "Atualizando readiness F2… Sem mutação, launch AWX nem exibição de segredo neste passo.";

/** Empty honesto — F2 ainda sem operação/WRITE (≠ GO live). */
export const MENSAGEM_F2_FORTIOS_EMPTY =
  "Prep F2 ainda incompleto. Complete WRITE, operação tipada e pré-voo — sem botão de execução real.";

/** Bloqueio de política — alerta a11y, sem eco de claim. */
export const MENSAGEM_F2_FORTIOS_BLOQUEIO_POLITICA =
  "Bloqueado por política F2. Revise RBAC, host identity, F1 RO ou decisão de segurança — sem contorno.";

/** Estados F2 que leitores devem anunciar como alerta. */
export function ehEstadoF2FortiosAlerta(estado: F2FortiosReadinessState): boolean {
  return estado === "blocked_by_policy";
}

/** Escopo fixo da operação tipada — microcopy UX. */
export const MENSAGEM_F2_FORTIOS_ESCOPO_ADDRESS_OBJECT =
  "Operação lab: Address Object (criar → RO presente → rollback delete → RO ausente). " +
  "Não altera policy, NAT, rota, interface nem VDOM. Sem botão de execução real neste ciclo.";

/** Sessão live permanece bloqueada até pré-voo GO — desenvolvimento/simulador pode seguir. */
export const MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA =
  "Sessão SC-FTG-W real bloqueada pelos controles operacionais. " +
  "Simulador, hashes HW e gates de código podem estar verdes independentemente.";

/** Pré-voo live GO — distinto de DEV_READY. */
export const MENSAGEM_F2_FORTIOS_LIVE_GO =
  "Pré-voo live GO (ready for real session). Ainda exige sessão server-side, " +
  "allowlist mínima e decisão humana — sem mutação automática neste painel.";

export const MENSAGEM_F2_FORTIOS_DEV_SIM_VERDE =
  "Desenvolvimento/simulador: playbooks HW homologados estruturalmente; " +
  "execução live exige pré-voo PRECHECK_PASS / GO_REAL_SESSION.";

export const MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA =
  "Sessão F2 concluída (F2_PASS / session done). Revise evidência sanitizada — sem reabrir mutação automática.";

export const MENSAGEM_F2_FORTIOS_SESSAO_ABORTADA =
  "Sessão F2 abortada (F2_ABORTED). Cleanup e evidência sanitizada obrigatórios — sem retry automático nem contorno de gate.";

export const MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO =
  "Cleanup F2 confirmado. Nenhum WRITE residual esperado neste inventário.";

export const MENSAGEM_F2_FORTIOS_NO_GO =
  "NO_GO_REAL_SESSION: pré-voo não autoriza sessão real. Resolva bloqueios factuais — sem contorno de gate neste painel.";

export const MENSAGEM_F2_FORTIOS_PREPARED =
  "Operação address_object PREPARED. Ainda exige pré-voo live, WRITE e sessão — sem botão de execução real.";

export const MENSAGEM_F2_FORTIOS_PRECHECK_PASS =
  "Pré-voo PRECHECK_PASS. Ainda exige GO_REAL_SESSION humano, sessão server-side e allowlist — sem mutação automática.";

/** Copy de código operacional SC-FTG-W (aliases documentais inclusos). */
export function mensagemUxCodigoScFtgW(
  code: string | null | undefined,
): string | null {
  return mensagemCampanhaDeCodigoScFtgW(code);
}

/** Passos humanos mínimos restantes (copy estável — sem segredos). */
export const PASSOS_HUMANOS_F2_FORTIOS_LIVE = [
  "Reseed fortigate-lab-ro pela UI/cofre (token RO válido — valor nunca nesta tela)",
  "Criar 3º executor SoD distinct e preencher §6 do formulário humano",
  "Confirmar janela UTC válida (reaprovação se expirada)",
  "Rodar pré-voo SC-FTG-W; só então ciclo create → RO → rollback → RO absent",
] as const;

/** Alias estável para testes/UX — mesma lista de passos humanos. */
export const MENSAGEM_F2_FORTIOS_PASSOS_HUMANOS_RESTANTES =
  PASSOS_HUMANOS_F2_FORTIOS_LIVE;
export type EstadoF2FortiosContexto = {
  f1RoPass: boolean;
  hostIdentityTlsConfirmada: boolean;
  aliasWritePresente: boolean;
  sessaoF2Ativa: boolean;
  operacaoTipo: string | null;
  operacaoAlvos: readonly string[];
  bloqueadoPorPolitica?: boolean;
  /** Bloqueio live opcional — não autoriza sessão; só informa UX. */
  liveBlockCode?: F2FortiosLiveBlockCode | null;
  passosHumanosRestantes?: readonly string[];
  /** Dev/sim estruturalmente verdes (hashes/testes) — independente do live. */
  devSimReady?: boolean;
};

/**
 * Snapshot documental dos bloqueios live conhecidos (lab 2026-09-25).
 * Não consulta cofre/DB — só para UX/prep até o humano concluir RO/SoD/janela.
 */
export function bloqueiosLiveConhecidosF2Fortios(): {
  live: F2FortiosLivePrereqResult;
  passos: readonly string[];
} {
  const live = avaliarPreRequisitosLiveF2Fortios({
    roCredentialOperational: false,
    writeCredentialPresent: true,
    sodExecutorDistinct: false,
    windowValid: true,
    hostIdentityOk: true,
    objectPrecheckOk: false,
    connectivityOk: true,
    hwHomologated: true,
    vaultAvailable: true,
    sessionNotExpired: true,
    playbookHashAligned: true,
  });
  return {
    live,
    passos:
      live.passosHumanosRestantes.length > 0
        ? live.passosHumanosRestantes
        : PASSOS_HUMANOS_F2_FORTIOS_LIVE,
  };
}

/** Contexto padrão UX quando F1 ok e operação address_object PREPARED (WRITE ausente). */
export function contextoF2FortiosAddressObjectPrep(opts?: {
  f1RoPass?: boolean;
  hostIdentityTlsConfirmada?: boolean;
  aliasWritePresente?: boolean;
  sessaoF2Ativa?: boolean;
  bloqueadoPorPolitica?: boolean;
  liveBlockCode?: F2FortiosLiveBlockCode | null;
  passosHumanosRestantes?: readonly string[];
  devSimReady?: boolean;
}): EstadoF2FortiosContexto {
  const known = bloqueiosLiveConhecidosF2Fortios();
  return {
    f1RoPass: opts?.f1RoPass ?? true,
    hostIdentityTlsConfirmada: opts?.hostIdentityTlsConfirmada ?? true,
    aliasWritePresente: opts?.aliasWritePresente ?? false,
    sessaoF2Ativa: opts?.sessaoF2Ativa ?? false,
    operacaoTipo: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
    // Token documental — não é id de appliance.
    operacaoAlvos: [F2_FORTIOS_ADDRESS_OBJECT_ALVO_DOC],
    ...(opts?.bloqueadoPorPolitica === undefined
      ? {}
      : { bloqueadoPorPolitica: opts.bloqueadoPorPolitica }),
    liveBlockCode:
      opts?.liveBlockCode !== undefined
        ? opts.liveBlockCode
        : known.live.blockCode,
    passosHumanosRestantes: opts?.passosHumanosRestantes ?? known.passos,
    devSimReady: opts?.devSimReady ?? true,
  };
}

export function operacaoTipadaDeclaradaNoContexto(
  ctx: Pick<EstadoF2FortiosContexto, "operacaoTipo" | "operacaoAlvos">,
): boolean {
  return operacaoF2FortiosDefinida({
    tipo: ctx.operacaoTipo,
    alvosDeclarados: ctx.operacaoAlvos,
  });
}

export function estadoF2FortiosDeContexto(
  ctx: EstadoF2FortiosContexto,
): F2FortiosReadinessState {
  const assessment = avaliarPrepF2Fortios({
    f1RoPass: ctx.f1RoPass,
    hostIdentityTlsConfirmada: ctx.hostIdentityTlsConfirmada,
    aliasWritePresente: ctx.aliasWritePresente,
    sessaoF2Ativa: ctx.sessaoF2Ativa,
    operacao: {
      tipo: ctx.operacaoTipo,
      alvosDeclarados: ctx.operacaoAlvos,
    },
    ...(ctx.bloqueadoPorPolitica === undefined
      ? {}
      : { bloqueadoPorPolitica: ctx.bloqueadoPorPolitica }),
  } satisfies F2FortiosPrepInput);

  return vereditoParaEstadoUi(assessment.verdict, ctx);
}

/** Veredito de prep honesto para UX (string canônica). */
export function vereditoPrepF2FortiosDeContexto(
  ctx: EstadoF2FortiosContexto,
): F2FortiosPrepVerdict {
  return avaliarPrepF2Fortios({
    f1RoPass: ctx.f1RoPass,
    hostIdentityTlsConfirmada: ctx.hostIdentityTlsConfirmada,
    aliasWritePresente: ctx.aliasWritePresente,
    sessaoF2Ativa: ctx.sessaoF2Ativa,
    operacao: {
      tipo: ctx.operacaoTipo,
      alvosDeclarados: ctx.operacaoAlvos,
    },
    ...(ctx.bloqueadoPorPolitica === undefined
      ? {}
      : { bloqueadoPorPolitica: ctx.bloqueadoPorPolitica }),
  } satisfies F2FortiosPrepInput).verdict;
}

/**
 * Execução real nunca é READY_FOR_EXECUTION se operação ou alias forem
 * desconhecidos/ausentes. O helper de prep sempre bloqueia execução.
 */
export function execucaoBloqueadaSemOpOuAlias(
  ctx: Pick<
    EstadoF2FortiosContexto,
    "operacaoTipo" | "aliasWritePresente" | "sessaoF2Ativa"
  >,
): boolean {
  const a = avaliarExecucaoF2Fortios({
    operacaoTipo: ctx.operacaoTipo,
    aliasWritePresente: ctx.aliasWritePresente,
    sessaoF2Ativa: ctx.sessaoF2Ativa,
  });
  return (
    a.verdict !== F2_FORTIOS_EXECUTION_VERDICT && a.execucaoPermitida === false
  );
}

function vereditoParaEstadoUi(
  verdict: F2FortiosPrepVerdict,
  ctx: EstadoF2FortiosContexto,
): F2FortiosReadinessState {
  switch (verdict) {
    case "BLOCKED":
      return "blocked_by_policy";
    case "PENDING_OPERATION_DEFINITION":
      if (ctx.f1RoPass && ctx.hostIdentityTlsConfirmada) {
        return "awaiting_operation_definition";
      }
      return "f2_not_started";
    case "PENDING_WRITE_CREDENTIAL":
      // Primário quando F1 OK + address_object PREPARED + WRITE ausente.
      return "awaiting_write_alias";
    case "PENDING_SECURITY_DECISION":
      return ctx.sessaoF2Ativa ? "awaiting_f2_session" : "blocked_by_policy";
    case "PRECHECK_READY":
      return "ready_for_f2_precheck";
    default:
      return "f2_not_started";
  }
}

export const F2_FORTIOS_UX_META = {
  gateId: F2_FORTIOS_GATE_ID,
  aliasRo: F2_FORTIOS_ALIAS_RO,
  aliasWrite: F2_FORTIOS_ALIAS_WRITE,
  commandClass: F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT,
  operacaoPreparada: F2_FORTIOS_OPERATION_PREPARED,
} as const;
