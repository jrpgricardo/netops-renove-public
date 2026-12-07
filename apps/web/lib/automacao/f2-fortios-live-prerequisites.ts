/**
 * Pré-requisitos live SC-FTG-W e máquina de estados de sessão.
 * Fail-closed: nunca autoriza mutação appliance a partir deste módulo sozinho.
 * Distinto do prep técnico (`avaliarPrepF2Fortios` → PRECHECK_READY).
 *
 * Cleanup allowlist/nft: a FSM só avalia snapshot puro
 * (`avaliarCleanupF2Fortios` / `cleanupF2FortiosCompleto`). Trap nft real,
 * allowlists temporárias e I/O em `.81`/`.82`/`.86` continuam operacionais
 * fora deste módulo — não há fingimento de I/O aqui.
 */

import {
  avaliarCleanupF2Fortios,
  cleanupF2FortiosCompleto,
  type F2FortiosCleanupSnapshot,
} from "./f2-fortios-cleanup-precheck.js";
import { F2_FORTIOS_GATE_ID } from "./f2-fortios-prep.js";

/** Códigos factuais de bloqueio live (pré-voo / gate de sessão). */
export const F2_FORTIOS_LIVE_BLOCK_CODES = [
  "PENDING_RO_CREDENTIAL_RESEED",
  "PENDING_SOD_EXECUTOR",
  "PENDING_WINDOW_REAPPROVAL",
  "PRECHECK_HOST_IDENTITY_DRIFT",
  "PRECHECK_OBJECT_CONFLICT",
  "PRECHECK_CONNECTIVITY_FAIL",
  "PENDING_HW_HOMOLOGATION",
  "PENDING_WRITE_CREDENTIAL",
  "PRECHECK_RO_VAULT_UNAVAILABLE",
  "PRECHECK_SESSION_EXPIRED",
  "PRECHECK_PLAYBOOK_HASH_DIVERGE",
] as const;

export type F2FortiosLiveBlockCode =
  (typeof F2_FORTIOS_LIVE_BLOCK_CODES)[number];

export const F2_FORTIOS_LIVE_VERDICTS = [
  "PRECHECK_PASS",
  "GO_REAL_SESSION",
  "PRECHECK_FAIL",
] as const;

export type F2FortiosLiveVerdict = (typeof F2_FORTIOS_LIVE_VERDICTS)[number];

/**
 * Estados de ciclo F2 Address Object (governança).
 * PREPARED = operação tipada pronta; execução live só após GO_REAL_SESSION.
 */
export const F2_FORTIOS_SESSION_STATES = [
  "PREPARED",
  "PRECHECK_BLOCKED",
  "GO_REAL_SESSION",
  "EXECUTING",
  "ROLLBACK_REQUIRED",
  "PASS",
  "ABORTED",
] as const;

export type F2FortiosSessionState =
  (typeof F2_FORTIOS_SESSION_STATES)[number];

export type F2FortiosLivePrereqInput = {
  /** Metadata RO ativa **e** valor no cofre operacionalmente legível (sem expor). */
  roCredentialOperational: boolean;
  /** Alias WRITE metadata presente (≠ RO). */
  writeCredentialPresent: boolean;
  /** Executor ≠ solicitante e ≠ aprovador (SoD strict). */
  sodExecutorDistinct: boolean;
  /** Janela humana ainda não expirada (e aprovada). */
  windowValid: boolean;
  /** Pin TLS confirmado e sem drift vs observado. */
  hostIdentityOk: boolean;
  /** Objeto alvo ausente / sem conflito de nome ou policy. */
  objectPrecheckOk: boolean;
  /** Conectividade exata executor→Forti (ex. TCP/443). */
  connectivityOk: boolean;
  /** Playbooks HW homologados (hashes/catálogo). */
  hwHomologated: boolean;
  /**
   * Cofre RO alcançável (HTTP) e versão legível sem expor valor.
   * Distinto de `roCredentialOperational` (reseed / metadata vs vault path).
   */
  vaultAvailable: boolean;
  /**
   * Sessão F2 já criada ainda dentro de ends_at.
   * true se ainda não há sessão (pré-criação) **ou** sessão ativa válida.
   * false → PRECHECK_SESSION_EXPIRED.
   */
  sessionNotExpired: boolean;
  /** content_hash disco / catálogo / AWX alinhados. */
  playbookHashAligned: boolean;
};

export type F2FortiosLivePrereqResult = {
  gateId: typeof F2_FORTIOS_GATE_ID;
  verdict: F2FortiosLiveVerdict;
  blockCode: F2FortiosLiveBlockCode | null;
  sessionState: "PRECHECK_BLOCKED" | "GO_REAL_SESSION";
  motivos: readonly string[];
  passosHumanosRestantes: readonly string[];
};

const TRANSICOES_PERMITIDAS: Readonly<
  Record<F2FortiosSessionState, readonly F2FortiosSessionState[]>
> = {
  PREPARED: ["PRECHECK_BLOCKED", "GO_REAL_SESSION", "ABORTED"],
  PRECHECK_BLOCKED: ["PREPARED", "GO_REAL_SESSION", "ABORTED"],
  GO_REAL_SESSION: ["EXECUTING", "ABORTED", "PRECHECK_BLOCKED"],
  EXECUTING: ["ROLLBACK_REQUIRED", "PASS", "ABORTED"],
  ROLLBACK_REQUIRED: ["PASS", "ABORTED"],
  PASS: [],
  ABORTED: [],
};

export type F2FortiosTransicaoOpts = {
  /**
   * Snapshot de cleanup (puro / unit). Obrigatório para qualquer arco → PASS.
   * Sem snapshot ou residual ≠ 0 → fail-closed (`CLEANUP_INCOMPLETE*`).
   * Em EXECUTING, o caller deve preferir `ROLLBACK_REQUIRED` até zeragem.
   */
  cleanup?: F2FortiosCleanupSnapshot;
};

/**
 * True somente se o snapshot declarar cleanup completo (tags/sessão/WRITE/allowlist = 0).
 * Sem snapshot → false (fail-closed). Não executa nft.
 */
export function podePassarComCleanup(
  snap: F2FortiosCleanupSnapshot | null | undefined,
): boolean {
  if (snap == null) return false;
  return cleanupF2FortiosCompleto(snap);
}

/**
 * Transição explícita — fail-closed se o arco não existir.
 * Arco → PASS exige `opts.cleanup` com `avaliarCleanupF2Fortios` ok=true.
 */
export function transicionarSessaoF2Fortios(
  from: F2FortiosSessionState,
  to: F2FortiosSessionState,
  opts?: F2FortiosTransicaoOpts,
): { ok: true; state: F2FortiosSessionState } | { ok: false; codigo: string } {
  const allowed = TRANSICOES_PERMITIDAS[from];
  if (!allowed.includes(to)) {
    return { ok: false, codigo: "f2_fortios_transicao_invalida" };
  }
  if (to === "PASS") {
    const snap = opts?.cleanup;
    if (!podePassarComCleanup(snap)) {
      const codigo =
        snap != null
          ? avaliarCleanupF2Fortios(snap).codigo
          : "CLEANUP_INCOMPLETE";
      return { ok: false, codigo };
    }
  }
  return { ok: true, state: to };
}

export function podeIniciarExecucaoF2Fortios(
  state: F2FortiosSessionState,
): boolean {
  return state === "GO_REAL_SESSION";
}

/**
 * Avalia pré-requisitos live em ordem fail-closed.
 * Nunca devolve GO se qualquer pré-condição falhar.
 */
export function avaliarPreRequisitosLiveF2Fortios(
  input: F2FortiosLivePrereqInput,
): F2FortiosLivePrereqResult {
  const passos: string[] = [];
  const motivos: string[] = [];

  const fail = (
    blockCode: F2FortiosLiveBlockCode,
    motivo: string,
    humano: string,
  ): F2FortiosLivePrereqResult => ({
    gateId: F2_FORTIOS_GATE_ID,
    verdict: "PRECHECK_FAIL",
    blockCode,
    sessionState: "PRECHECK_BLOCKED",
    motivos: [...motivos, motivo],
    passosHumanosRestantes: [...passos, humano],
  });

  if (!input.hostIdentityOk) {
    return fail(
      "PRECHECK_HOST_IDENTITY_DRIFT",
      "host_identity_drift_ou_pendente",
      "Revalidar/confirm TLS (anti-TOFU) na UI — sem TOFU automático",
    );
  }
  if (!input.vaultAvailable) {
    return fail(
      "PRECHECK_RO_VAULT_UNAVAILABLE",
      "cofre_ro_http_indisponivel",
      "Restaurar OpenBao/caminho RO (HTTP 200 na versão; sem kv get no chat)",
    );
  }
  if (!input.roCredentialOperational) {
    return fail(
      "PENDING_RO_CREDENTIAL_RESEED",
      "cofre_ro_nao_operacional",
      "Reseed fortigate-lab-ro pela UI/cofre (token RO; nunca chat/Git)",
    );
  }
  if (!input.writeCredentialPresent) {
    return fail(
      "PENDING_WRITE_CREDENTIAL",
      "alias_write_ausente",
      "Cadastrar fortigate-lab-write via UI (metadata; valor só no cofre)",
    );
  }
  if (!input.sodExecutorDistinct) {
    return fail(
      "PENDING_SOD_EXECUTOR",
      "executor_sod_ausente_ou_nao_distinto",
      "Criar 3º executor ≠ solicitante/aprovador e preencher §6 do formulário humano",
    );
  }
  if (!input.windowValid) {
    return fail(
      "PENDING_WINDOW_REAPPROVAL",
      "janela_expirada_ou_ausente",
      "Aprovar nova janela UTC no formulário humano SC-FTG-W",
    );
  }
  if (!input.sessionNotExpired) {
    return fail(
      "PRECHECK_SESSION_EXPIRED",
      "sessao_f2_expirada",
      "Revogar sessão expirada e criar nova dentro da janela autorizada",
    );
  }
  if (!input.hwHomologated) {
    return fail(
      "PENDING_HW_HOMOLOGATION",
      "playbook_hw_nao_homologado",
      "Homologar catálogo/hashes HW Address Object (lab)",
    );
  }
  if (!input.playbookHashAligned) {
    return fail(
      "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      "content_hash_divergente",
      "Alinhar content_hash disco/catálogo/AWX e republicar versão (sem overwrite)",
    );
  }
  if (!input.connectivityOk) {
    return fail(
      "PRECHECK_CONNECTIVITY_FAIL",
      "conectividade_executor_forti_falhou",
      "Corrigir caminho TCP exato AWX→Forti :443 (sem CIDR amplo)",
    );
  }
  if (!input.objectPrecheckOk) {
    return fail(
      "PRECHECK_OBJECT_CONFLICT",
      "objeto_presente_ou_conflito_policy",
      "Resolver conflito de nome/policy no lab antes da sessão (ou escolher outro object_name)",
    );
  }

  return {
    gateId: F2_FORTIOS_GATE_ID,
    verdict: "GO_REAL_SESSION",
    blockCode: null,
    sessionState: "GO_REAL_SESSION",
    motivos: ["precheck_pass_live"],
    passosHumanosRestantes: [],
  };
}

/** True somente para GO_REAL_SESSION. PRECHECK_PASS ainda não inicia o ciclo. */
export function ehGoRealSessionF2Fortios(
  verdict: F2FortiosLiveVerdict,
): boolean {
  return verdict === "GO_REAL_SESSION";
}

/**
 * Readiness de *desenvolvimento* — verde mesmo com live bloqueado.
 * Não autoriza sessão real.
 */
export function avaliarDevReadinessF2Fortios(input: {
  simTestsGreen: boolean;
  unitContractGreen: boolean;
  hwStructureHomologated: boolean;
  live: F2FortiosLivePrereqResult;
}): {
  verdict: "DEV_READY_PENDING_LIVE_PREREQUISITES" | "DEV_BLOCKED_BY_CODE_ISSUE";
  liveBlocked: boolean;
  blockCode: F2FortiosLiveBlockCode | null;
  passosHumanosRestantes: readonly string[];
} {
  if (
    !input.simTestsGreen ||
    !input.unitContractGreen ||
    !input.hwStructureHomologated
  ) {
    return {
      verdict: "DEV_BLOCKED_BY_CODE_ISSUE",
      liveBlocked: input.live.verdict !== "GO_REAL_SESSION",
      blockCode: input.live.blockCode,
      passosHumanosRestantes: input.live.passosHumanosRestantes,
    };
  }
  return {
    verdict: "DEV_READY_PENDING_LIVE_PREREQUISITES",
    liveBlocked: input.live.verdict !== "GO_REAL_SESSION",
    blockCode: input.live.blockCode,
    passosHumanosRestantes: input.live.passosHumanosRestantes,
  };
}
