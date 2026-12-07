/**
 * Copy operador da campanha de readiness F1/F2 (CML · IOS-XE · Forti).
 * Estados factuais — sem inventar dados de appliance, sem token/FP completo.
 */

import {
  avaliarFeatureSetCmlIosxeVlan,
  type CmlIosxeFeatureSetInput,
  type CmlIosxeFeatureSetResult,
} from "@/lib/automacao/cml-iosxe-feature-set.js";
import type { F2FortiosLiveBlockCode } from "@/lib/automacao/f2-fortios-live-prerequisites.js";
import { textoF1VazaSegredo } from "@/lib/devices/f1-readiness.js";

/** Estados de campanha cobertos pela UX (rótulo + mensagem). */
export const LAB_READINESS_CAMPAIGN_STATES = [
  "ready_for_development",
  "ready_for_real_session",
  "prepared",
  "precheck_pass",
  "no_go_real_session",
  "vault_block",
  "vault_unavailable",
  "sod_block",
  "window_block",
  "session_expired",
  "playbook_hash_diverge",
  "host_identity_drift",
  "object_conflict",
  "connectivity_fail",
  "hw_homologation_pending",
  "feature_set_incompatible",
  "session_executing",
  "rollback_required",
  "session_done",
  "session_aborted",
  "cleanup_done",
] as const;

export type LabReadinessCampaignState =
  (typeof LAB_READINESS_CAMPAIGN_STATES)[number];

export const ROTULO_LAB_READINESS_CAMPAIGN: Readonly<
  Record<LabReadinessCampaignState, string>
> = {
  ready_for_development:
    "Pronto para desenvolvimento (simulador / código)",
  ready_for_real_session: "Pronto para sessão real (pré-voo GO)",
  prepared: "Operação tipada PREPARED (sem mutação)",
  precheck_pass: "Pré-voo PRECHECK_PASS",
  no_go_real_session: "NO_GO_REAL_SESSION (pré-voo bloqueado)",
  vault_block: "Bloqueado pelo cofre (alias RO/WRITE)",
  vault_unavailable: "Cofre RO indisponível (HTTP/caminho)",
  sod_block: "Bloqueado por SoD (executor distinto)",
  window_block: "Bloqueado por janela de mudança",
  session_expired: "Sessão F2 expirada",
  playbook_hash_diverge: "Hash de playbook divergente",
  host_identity_drift: "Host identity TLS divergente",
  object_conflict: "Conflito de objeto Address",
  connectivity_fail: "Conectividade executor→Forti falhou",
  hw_homologation_pending: "Playbook HW não homologado",
  feature_set_incompatible:
    "Feature set incompatível com a operação lab",
  session_executing: "Ciclo em execução (EXECUTING)",
  rollback_required: "Rollback obrigatório (ROLLBACK_REQUIRED)",
  session_done: "F2_PASS — sessão concluída",
  session_aborted: "F2_ABORTED — sessão abortada",
  cleanup_done: "Cleanup confirmado",
};

/**
 * Mensagens honestas — descrevem a regra, nunca valor de cofre,
 * fingerprint completo, JWT ou endpoint sensível.
 */
export const MENSAGEM_LAB_READINESS_CAMPAIGN: Readonly<
  Record<LabReadinessCampaignState, string>
> = {
  ready_for_development:
    "Gates de código/simulador verdes. Isso não autoriza sessão live nem mutação no appliance.",
  ready_for_real_session:
    "Pré-voo live GO. Ainda exige sessão server-side, allowlist mínima e decisão humana antes de mutar.",
  prepared:
    "Operação address_object tipada e pronta (PREPARED). Ainda exige pré-voo live, WRITE, sessão e decisão humana — sem botão de execução neste painel.",
  precheck_pass:
    "Pré-requisitos live factuais PASS (PRECHECK_PASS). Ainda não é mutação: exige GO_REAL_SESSION humano, sessão server-side e allowlist mínima.",
  no_go_real_session:
    "Pré-voo NÃO autoriza sessão real (NO_GO_REAL_SESSION). Resolva bloqueios factuais (cofre/SoD/janela/hash/HI) — sem contorno de gate nem mutação.",
  vault_block:
    "Alias RO/WRITE ausente ou cofre não operacional. Cadastre/reseed pela UI — valor nunca nesta tela.",
  vault_unavailable:
    "OpenBao/caminho RO não responde ou versão ilegível. Restaure o cofre (HTTP 200 na versão) antes do pré-voo — valor nunca nesta tela.",
  sod_block:
    "Executor deve ser distinto do solicitante e do aprovador (SoD strict). Sem contorno de política.",
  window_block:
    "Janela de mudança ausente, ainda fechada ou expirada. Confirme ou reaprove na UI humana antes de retomar o pré-voo.",
  session_expired:
    "Sessão F2 ultrapassou ends_at. Revogue e abra nova sessão dentro da janela — sem reutilizar sessão expirada.",
  playbook_hash_diverge:
    "content_hash disco/catálogo/AWX desalinhado. Alinhe e republicar versão (sem overwrite) antes de GO — sem mutação automática.",
  host_identity_drift:
    "Pin TLS diverge do observado ou está pendente. Revalide/confirm na UI (anti-TOFU) — sem TOFU automático nem fingerprint completo nesta tela.",
  object_conflict:
    "Objeto alvo presente ou conflito de policy. Resolva no lab ou escolha outro object_name antes da sessão.",
  connectivity_fail:
    "Caminho TCP exato AWX→Forti :443 falhou. Corrija allowlist mínima — sem CIDR amplo nem mutação.",
  hw_homologation_pending:
    "Catálogo/hashes HW Address Object ainda não homologados no lab. Sem launch AWX mutador neste estado.",
  feature_set_incompatible:
    "Nó IOL/unsupported ou feature set desconhecido para VLAN L2 lab. Sem inventar capacidade — exige prova RO e tag capable.",
  session_executing:
    "Mutação em andamento (EXECUTING). Rollback e pós-check de ausência ainda pendentes.",
  rollback_required:
    "Rollback obrigatório (ROLLBACK_REQUIRED). O ciclo não está concluído enquanto o pós-check final não confirmar o objeto ausente.",
  session_done:
    "Ciclo F2 encerrado com sucesso operacional (F2_PASS). Revise evidência sanitizada; sem reabrir mutação automática.",
  session_aborted:
    "Ciclo F2 abortado (F2_ABORTED). Cleanup e evidência sanitizada obrigatórios — sem retry automático nem contorno de gate.",
  cleanup_done:
    "Cleanup confirmado (allowlist temporária / sessão). Nenhum WRITE residual esperado neste inventário.",
};

/**
 * Códigos live F2 Forti → estado de campanha (inventário completo).
 * Inclui PRECHECK_* novos (vault/sessão/hash) e correlatos do pré-voo.
 */
export const LIVE_BLOCK_PARA_CAMPANHA: Readonly<
  Record<F2FortiosLiveBlockCode, LabReadinessCampaignState>
> = {
  PENDING_RO_CREDENTIAL_RESEED: "vault_block",
  PENDING_WRITE_CREDENTIAL: "vault_block",
  PENDING_SOD_EXECUTOR: "sod_block",
  PENDING_WINDOW_REAPPROVAL: "window_block",
  PRECHECK_RO_VAULT_UNAVAILABLE: "vault_unavailable",
  PRECHECK_SESSION_EXPIRED: "session_expired",
  PRECHECK_PLAYBOOK_HASH_DIVERGE: "playbook_hash_diverge",
  PRECHECK_HOST_IDENTITY_DRIFT: "host_identity_drift",
  PRECHECK_OBJECT_CONFLICT: "object_conflict",
  PRECHECK_CONNECTIVITY_FAIL: "connectivity_fail",
  PENDING_HW_HOMOLOGATION: "hw_homologation_pending",
};

/**
 * Códigos operacionais SC-FTG-W (FSM / campanha / evidência) → estado UX.
 * Inclui aliases documentais (PENDING_WINDOW, PLAYBOOK_HASH_DIVERGE, F2_*).
 * Nunca inventa GO a partir de código desconhecido.
 */
export const SC_FTG_W_CODIGO_PARA_CAMPANHA: Readonly<
  Record<string, LabReadinessCampaignState>
> = {
  PREPARED: "prepared",
  PENDING_RO_CREDENTIAL_RESEED: "vault_block",
  PENDING_WRITE_CREDENTIAL: "vault_block",
  PENDING_SOD_EXECUTOR: "sod_block",
  PENDING_WINDOW: "window_block",
  PENDING_WINDOW_REAPPROVAL: "window_block",
  PENDING_WINDOW_NOT_OPEN: "window_block",
  PLAYBOOK_HASH_DIVERGE: "playbook_hash_diverge",
  PRECHECK_PLAYBOOK_HASH_DIVERGE: "playbook_hash_diverge",
  PRECHECK_RO_VAULT_UNAVAILABLE: "vault_unavailable",
  PRECHECK_SESSION_EXPIRED: "session_expired",
  PRECHECK_HOST_IDENTITY_DRIFT: "host_identity_drift",
  PRECHECK_OBJECT_CONFLICT: "object_conflict",
  PRECHECK_CONNECTIVITY_FAIL: "connectivity_fail",
  PENDING_HW_HOMOLOGATION: "hw_homologation_pending",
  PRECHECK_PASS: "precheck_pass",
  GO_REAL_SESSION: "ready_for_real_session",
  NO_GO_REAL_SESSION: "no_go_real_session",
  EXECUTING: "session_executing",
  ROLLBACK_REQUIRED: "rollback_required",
  F2_PASS: "session_done",
  PASS: "session_done",
  F2_ABORTED: "session_aborted",
  ABORTED: "session_aborted",
  CLEANUP_DONE: "cleanup_done",
};

/** Inventário mínimo Agente D — códigos que a UX SC-FTG-W deve cobrir. */
export const SC_FTG_W_UX_CODIGOS_OBRIGATORIOS = [
  "PREPARED",
  "PENDING_RO_CREDENTIAL_RESEED",
  "PENDING_SOD_EXECUTOR",
  "PENDING_WINDOW",
  "PLAYBOOK_HASH_DIVERGE",
  "PRECHECK_PASS",
  "NO_GO_REAL_SESSION",
  "F2_ABORTED",
  "F2_PASS",
] as const;

export function campaignStateDeLiveBlock(
  code: F2FortiosLiveBlockCode | null | undefined,
): LabReadinessCampaignState | null {
  if (!code) return null;
  return LIVE_BLOCK_PARA_CAMPANHA[code];
}

export function campaignStateDeCodigoScFtgW(
  code: string | null | undefined,
): LabReadinessCampaignState | null {
  if (!code) return null;
  return SC_FTG_W_CODIGO_PARA_CAMPANHA[code] ?? null;
}

export function mensagemCampanhaDeLiveBlock(
  code: F2FortiosLiveBlockCode | null | undefined,
): string | null {
  const estado = campaignStateDeLiveBlock(code);
  if (!estado) return null;
  return `${ROTULO_LAB_READINESS_CAMPAIGN[estado]}. ${MENSAGEM_LAB_READINESS_CAMPAIGN[estado]}`;
}

/** Copy a partir de código operacional/documental SC-FTG-W (inclui aliases). */
export function mensagemCampanhaDeCodigoScFtgW(
  code: string | null | undefined,
): string | null {
  const estado = campaignStateDeCodigoScFtgW(code);
  if (!estado) return null;
  return `${ROTULO_LAB_READINESS_CAMPAIGN[estado]}. ${MENSAGEM_LAB_READINESS_CAMPAIGN[estado]}`;
}

/** True se o inventário Agente D tem rótulo+mensagem sanitizados. */
export function inventarioScFtgWUxCompleto(): boolean {
  return SC_FTG_W_UX_CODIGOS_OBRIGATORIOS.every(
    (c) => SC_FTG_W_CODIGO_PARA_CAMPANHA[c] != null,
  );
}

/** Copy feature-set CML IOS-XE — IOL unsupported vs L2 capable vs desconhecido. */
export function mensagemCampanhaFeatureSet(
  result: CmlIosxeFeatureSetResult,
): {
  estado: LabReadinessCampaignState | "feature_set_l2_capable";
  rotulo: string;
  mensagem: string;
} {
  if (result.ok) {
    return {
      estado: "feature_set_l2_capable",
      rotulo: "Feature set L2 capable (VLAN lab)",
      mensagem:
        "Tag cml_iosxe_vlan_l2_capable presente e sem marcador IOL/unsupported. " +
        "Compatível com playbook VLAN L2 lab — ainda exige WRITE, sessão e pré-voo.",
    };
  }
  const detalhe =
    result.reason === "tag_iol_ou_unsupported" ||
    result.reason === "discovery_iol_marker"
      ? "Marcador IOL ou tag unsupported — VLAN L2 lab bloqueada (fail-closed)."
      : "Feature set desconhecido (sem tag capable) — bloqueio fail-closed até prova RO.";
  return {
    estado: "feature_set_incompatible",
    rotulo: ROTULO_LAB_READINESS_CAMPAIGN.feature_set_incompatible,
    mensagem: `${MENSAGEM_LAB_READINESS_CAMPAIGN.feature_set_incompatible} ${detalhe}`,
  };
}

export function avaliarCopyFeatureSetCampanha(
  input: CmlIosxeFeatureSetInput,
): ReturnType<typeof mensagemCampanhaFeatureSet> {
  return mensagemCampanhaFeatureSet(avaliarFeatureSetCmlIosxeVlan(input));
}

/** Dev ready vs live GO — nunca confundir os dois. */
export function mensagemCampanhaDevVsLive(opts: {
  devReady: boolean;
  liveGo: boolean;
}): {
  primary: LabReadinessCampaignState;
  rotulo: string;
  mensagem: string;
} {
  if (opts.liveGo) {
    return {
      primary: "ready_for_real_session",
      rotulo: ROTULO_LAB_READINESS_CAMPAIGN.ready_for_real_session,
      mensagem: MENSAGEM_LAB_READINESS_CAMPAIGN.ready_for_real_session,
    };
  }
  if (opts.devReady) {
    return {
      primary: "ready_for_development",
      rotulo: ROTULO_LAB_READINESS_CAMPAIGN.ready_for_development,
      mensagem: MENSAGEM_LAB_READINESS_CAMPAIGN.ready_for_development,
    };
  }
  return {
    primary: "ready_for_development",
    rotulo: "Desenvolvimento ainda bloqueado",
    mensagem:
      "Gates de código/simulador incompletos. Corrija testes/HW estrutural antes de tratar como DEV_READY.",
  };
}

export function textoCampanhaVazaSegredo(texto: string): boolean {
  if (textoF1VazaSegredo(texto)) return true;
  // Fingerprint completo (SHA-256 hex 64) — UI só pode truncar/omitir.
  if (/\b[a-f0-9]{64}\b/i.test(texto)) return true;
  if (/fingerprint\s*(completo|full|=|:)\s*[a-f0-9:]{20,}/i.test(texto)) {
    return true;
  }
  return false;
}

/** Todas as mensagens de campanha passam na sanitização. */
export function assertCampanhaCopySanitizada(): void {
  for (const s of LAB_READINESS_CAMPAIGN_STATES) {
    if (textoCampanhaVazaSegredo(ROTULO_LAB_READINESS_CAMPAIGN[s])) {
      throw new Error(`rótulo vaza segredo: ${s}`);
    }
    if (textoCampanhaVazaSegredo(MENSAGEM_LAB_READINESS_CAMPAIGN[s])) {
      throw new Error(`mensagem vaza segredo: ${s}`);
    }
  }
}
