/**
 * Campanha UX readiness — copy/estados F1/F2 (vault, SoD, janela, feature-set,
 * session/cleanup done, DEV vs live GO). Sem Playwright.
 */
import { describe, expect, it } from "vitest";
import {
  CML_IOSXE_FEATURE_SET_IOL_TAG,
  CML_IOSXE_VLAN_L2_CAPABLE_TAG,
  CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG,
} from "@/lib/automacao/cml-iosxe-feature-set.js";
import {
  LAB_READINESS_CAMPAIGN_STATES,
  MENSAGEM_LAB_READINESS_CAMPAIGN,
  ROTULO_LAB_READINESS_CAMPAIGN,
  SC_FTG_W_UX_CODIGOS_OBRIGATORIOS,
  assertCampanhaCopySanitizada,
  avaliarCopyFeatureSetCampanha,
  campaignStateDeCodigoScFtgW,
  campaignStateDeLiveBlock,
  inventarioScFtgWUxCompleto,
  mensagemCampanhaDeCodigoScFtgW,
  mensagemCampanhaDeLiveBlock,
  mensagemCampanhaDevVsLive,
  textoCampanhaVazaSegredo,
} from "@/lib/devices/lab-readiness-campaign-copy.js";
import {
  estadoF1DeOperacional,
  ROTULO_F1_READYNESS,
  ACAO_SUGERIDA_F1,
  textoF1VazaSegredo,
} from "@/lib/devices/f1-readiness.js";
import {
  MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO,
  MENSAGEM_F2_FORTIOS_DEV_SIM_VERDE,
  MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA,
  MENSAGEM_F2_FORTIOS_LIVE_GO,
  MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA,
  mensagemUxDevVsLiveF2Fortios,
  mensagemUxLiveBlockF2Fortios,
} from "@/lib/devices/f2-fortios-readiness.js";

describe("lab-readiness-campaign-copy", () => {
  it("cobre os estados de campanha com rótulo e mensagem", () => {
    expect(LAB_READINESS_CAMPAIGN_STATES).toEqual([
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
    ]);
    for (const s of LAB_READINESS_CAMPAIGN_STATES) {
      expect(ROTULO_LAB_READINESS_CAMPAIGN[s].length).toBeGreaterThan(8);
      expect(MENSAGEM_LAB_READINESS_CAMPAIGN[s].length).toBeGreaterThan(20);
      expect(textoCampanhaVazaSegredo(ROTULO_LAB_READINESS_CAMPAIGN[s])).toBe(
        false,
      );
      expect(textoCampanhaVazaSegredo(MENSAGEM_LAB_READINESS_CAMPAIGN[s])).toBe(
        false,
      );
    }
    expect(() => assertCampanhaCopySanitizada()).not.toThrow();
  });

  it("mapeia vault / SoD / janela / PRECHECK_* a partir dos códigos live F2", () => {
    expect(campaignStateDeLiveBlock("PENDING_RO_CREDENTIAL_RESEED")).toBe(
      "vault_block",
    );
    expect(campaignStateDeLiveBlock("PENDING_WRITE_CREDENTIAL")).toBe(
      "vault_block",
    );
    expect(campaignStateDeLiveBlock("PENDING_SOD_EXECUTOR")).toBe("sod_block");
    expect(campaignStateDeLiveBlock("PENDING_WINDOW_REAPPROVAL")).toBe(
      "window_block",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_RO_VAULT_UNAVAILABLE")).toBe(
      "vault_unavailable",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_SESSION_EXPIRED")).toBe(
      "session_expired",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_PLAYBOOK_HASH_DIVERGE")).toBe(
      "playbook_hash_diverge",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_HOST_IDENTITY_DRIFT")).toBe(
      "host_identity_drift",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_OBJECT_CONFLICT")).toBe(
      "object_conflict",
    );
    expect(campaignStateDeLiveBlock("PRECHECK_CONNECTIVITY_FAIL")).toBe(
      "connectivity_fail",
    );
    expect(campaignStateDeLiveBlock("PENDING_HW_HOMOLOGATION")).toBe(
      "hw_homologation_pending",
    );
    expect(campaignStateDeLiveBlock(null)).toBeNull();
    expect(mensagemCampanhaDeLiveBlock("PENDING_SOD_EXECUTOR")).toMatch(/SoD/i);
    expect(mensagemCampanhaDeLiveBlock("PENDING_RO_CREDENTIAL_RESEED")).toMatch(
      /cofre|alias/i,
    );
    expect(
      mensagemCampanhaDeLiveBlock("PENDING_WINDOW_REAPPROVAL"),
    ).toMatch(/janela/i);
    expect(
      mensagemCampanhaDeLiveBlock("PRECHECK_RO_VAULT_UNAVAILABLE"),
    ).toMatch(/OpenBao|cofre/i);
    expect(mensagemCampanhaDeLiveBlock("PRECHECK_SESSION_EXPIRED")).toMatch(
      /expir/i,
    );
    expect(
      mensagemCampanhaDeLiveBlock("PRECHECK_PLAYBOOK_HASH_DIVERGE"),
    ).toMatch(/content_hash|hash/i);
  });

  it("distingue ready_for_development de ready_for_real_session", () => {
    const live = mensagemCampanhaDevVsLive({
      devReady: true,
      liveGo: true,
    });
    expect(live.primary).toBe("ready_for_real_session");
    const dev = mensagemCampanhaDevVsLive({
      devReady: true,
      liveGo: false,
    });
    expect(dev.primary).toBe("ready_for_development");
    expect(dev.mensagem).toMatch(/não autoriza sessão live/i);
    expect(MENSAGEM_LAB_READINESS_CAMPAIGN.ready_for_development).toMatch(
      /não autoriza sessão live/i,
    );
    expect(live.mensagem).not.toMatch(/não autoriza sessão live/i);
  });

  it("feature-set: IOL unsupported vs L2 capable vs desconhecido", () => {
    const iol = avaliarCopyFeatureSetCampanha({
      tags: [CML_IOSXE_FEATURE_SET_IOL_TAG],
      reportedModel: null,
      osVersion: null,
    });
    expect(iol.estado).toBe("feature_set_incompatible");
    expect(iol.mensagem).toMatch(/IOL|unsupported/i);
    expect(textoCampanhaVazaSegredo(iol.mensagem)).toBe(false);

    const unsupported = avaliarCopyFeatureSetCampanha({
      tags: [CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG],
      reportedModel: null,
      osVersion: null,
    });
    expect(unsupported.estado).toBe("feature_set_incompatible");

    const capable = avaliarCopyFeatureSetCampanha({
      tags: [CML_IOSXE_VLAN_L2_CAPABLE_TAG],
      reportedModel: "IOSvL2",
      osVersion: "17.x",
    });
    expect(capable.estado).toBe("feature_set_l2_capable");
    expect(capable.mensagem).toMatch(/capable/i);
    expect(capable.mensagem).not.toMatch(/autoriza mutação|execute awx/i);

    const unknown = avaliarCopyFeatureSetCampanha({
      tags: ["lab_f1"],
      reportedModel: null,
      osVersion: null,
    });
    expect(unknown.estado).toBe("feature_set_incompatible");
    expect(unknown.mensagem).toMatch(/desconhecido/i);
  });

  it("nunca embute token JWT ou FP SHA-256 completo na copy", () => {
    expect(
      textoCampanhaVazaSegredo(
        "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.aaa.bbb",
      ),
    ).toBe(true);
    expect(
      textoCampanhaVazaSegredo(
        "fp=" + "a".repeat(64),
      ),
    ).toBe(true);
    expect(textoCampanhaVazaSegredo("fingerprint truncado ok")).toBe(false);
  });

  it("Agente D — inventário SC-FTG-W (PREPARED…F2_PASS) com copy factual", () => {
    expect(inventarioScFtgWUxCompleto()).toBe(true);
    expect(SC_FTG_W_UX_CODIGOS_OBRIGATORIOS).toEqual([
      "PREPARED",
      "PENDING_RO_CREDENTIAL_RESEED",
      "PENDING_SOD_EXECUTOR",
      "PENDING_WINDOW",
      "PLAYBOOK_HASH_DIVERGE",
      "PRECHECK_PASS",
      "NO_GO_REAL_SESSION",
      "F2_ABORTED",
      "F2_PASS",
    ]);
    expect(campaignStateDeCodigoScFtgW("PREPARED")).toBe("prepared");
    expect(campaignStateDeCodigoScFtgW("PENDING_WINDOW")).toBe("window_block");
    expect(campaignStateDeCodigoScFtgW("PLAYBOOK_HASH_DIVERGE")).toBe(
      "playbook_hash_diverge",
    );
    expect(campaignStateDeCodigoScFtgW("PRECHECK_PASS")).toBe("precheck_pass");
    expect(campaignStateDeCodigoScFtgW("NO_GO_REAL_SESSION")).toBe(
      "no_go_real_session",
    );
    expect(campaignStateDeCodigoScFtgW("F2_PASS")).toBe("session_done");
    expect(campaignStateDeCodigoScFtgW("EXECUTING")).toBe("session_executing");
    expect(campaignStateDeCodigoScFtgW("ROLLBACK_REQUIRED")).toBe(
      "rollback_required",
    );
    expect(mensagemCampanhaDeCodigoScFtgW("EXECUTING")).toMatch(/EXECUTING/);
    expect(mensagemCampanhaDeCodigoScFtgW("EXECUTING")).not.toMatch(/F2_PASS/);
    expect(mensagemCampanhaDeCodigoScFtgW("ROLLBACK_REQUIRED")).toMatch(
      /ROLLBACK_REQUIRED/,
    );
    expect(mensagemCampanhaDeCodigoScFtgW("ROLLBACK_REQUIRED")).not.toMatch(
      /F2_PASS/,
    );
    expect(campaignStateDeCodigoScFtgW("F2_ABORTED")).toBe("session_aborted");
    for (const c of SC_FTG_W_UX_CODIGOS_OBRIGATORIOS) {
      const msg = mensagemCampanhaDeCodigoScFtgW(c);
      expect(msg).toBeTruthy();
      expect(textoCampanhaVazaSegredo(msg!)).toBe(false);
      expect(msg!.toLowerCase()).not.toMatch(
        /contorne o gate e execute|force.?go|skip.?precheck/i,
      );
    }
    expect(mensagemCampanhaDeCodigoScFtgW("NO_GO_REAL_SESSION")).toMatch(
      /NO_GO|não autoriza/i,
    );
    expect(mensagemCampanhaDeCodigoScFtgW("F2_PASS")).toMatch(/F2_PASS/i);
    expect(mensagemCampanhaDeCodigoScFtgW("F2_ABORTED")).toMatch(/F2_ABORTED/i);
  });
});

describe("F1 — session done / cleanup done", () => {
  it("cleanup_confirmed mapeia para cleanup_done (≠ read_complete)", () => {
    expect(estadoF1DeOperacional("cleanup_confirmed")).toBe("cleanup_done");
    expect(estadoF1DeOperacional("validate_success")).toBe("read_complete");
    expect(ROTULO_F1_READYNESS.cleanup_done).toMatch(/Cleanup/i);
    expect(ROTULO_F1_READYNESS.read_complete).toMatch(/sessão F1|Leitura RO/i);
    expect(ACAO_SUGERIDA_F1.cleanup_done).toMatch(/Cleanup confirmado/i);
    expect(textoF1VazaSegredo(ACAO_SUGERIDA_F1.cleanup_done)).toBe(false);
    expect(textoF1VazaSegredo(ACAO_SUGERIDA_F1.read_complete)).toBe(false);
  });
});

describe("F2 — painel alinha copy aos pré-requisitos live", () => {
  it("vault / SoD / janela / PRECHECK_* via mensagemUxLiveBlockF2Fortios", () => {
    expect(mensagemUxLiveBlockF2Fortios("PENDING_RO_CREDENTIAL_RESEED")).toMatch(
      /cofre|alias/i,
    );
    expect(mensagemUxLiveBlockF2Fortios("PENDING_SOD_EXECUTOR")).toMatch(/SoD/i);
    expect(mensagemUxLiveBlockF2Fortios("PENDING_WINDOW_REAPPROVAL")).toMatch(
      /janela/i,
    );
    expect(mensagemUxLiveBlockF2Fortios("PRECHECK_RO_VAULT_UNAVAILABLE")).toMatch(
      /OpenBao|cofre/i,
    );
    expect(mensagemUxLiveBlockF2Fortios("PRECHECK_SESSION_EXPIRED")).toMatch(
      /expir/i,
    );
    expect(
      mensagemUxLiveBlockF2Fortios("PRECHECK_PLAYBOOK_HASH_DIVERGE"),
    ).toMatch(/content_hash|hash/i);
    expect(
      mensagemUxLiveBlockF2Fortios("PRECHECK_HOST_IDENTITY_DRIFT"),
    ).toMatch(/TLS|anti-TOFU|fingerprint/i);
    expect(mensagemUxLiveBlockF2Fortios(null)).toBeNull();
  });

  it("DEV_READY ≠ GO live; GO mostra ready_for_real_session", () => {
    const bloqueado = mensagemUxDevVsLiveF2Fortios({
      devSimReady: true,
      liveBlockCode: "PENDING_RO_CREDENTIAL_RESEED",
    });
    expect(bloqueado.liveBloqueada).toBe(true);
    expect(bloqueado.mensagem).toMatch(/cofre|alias/i);
    expect(bloqueado.campanhaEstado).toBe("vault_block");

    const hash = mensagemUxDevVsLiveF2Fortios({
      devSimReady: true,
      liveBlockCode: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
    });
    expect(hash.liveBloqueada).toBe(true);
    expect(hash.campanhaEstado).toBe("playbook_hash_diverge");
    expect(hash.rotulo).toMatch(/hash/i);

    const go = mensagemUxDevVsLiveF2Fortios({
      devSimReady: true,
      liveBlockCode: null,
    });
    expect(go.liveBloqueada).toBe(false);
    expect(go.rotulo).toMatch(/sessão real|Pré-voo|GO/i);
    expect(go.campanhaEstado).toBe("ready_for_real_session");
    const devPendente = mensagemUxDevVsLiveF2Fortios({
      devSimReady: false,
      liveBlockCode: null,
    });
    expect(devPendente.liveBloqueada).toBe(false);
    expect(devPendente.campanhaEstado).toBe("ready_for_development");
    expect(devPendente.mensagem).not.toMatch(/GO_REAL_SESSION|ready for real session/i);
    expect(MENSAGEM_F2_FORTIOS_LIVE_GO).toMatch(/ready for real session/i);
    expect(MENSAGEM_F2_FORTIOS_DEV_SIM_VERDE).toMatch(/Desenvolvimento/i);
    expect(MENSAGEM_F2_FORTIOS_LIVE_BLOQUEADA).toMatch(/bloqueada/i);
  });

  it("session done e cleanup done sem segredo", () => {
    expect(MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA).toMatch(/F2_PASS|session done/i);
    expect(MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO).toMatch(/Cleanup/i);
    expect(textoCampanhaVazaSegredo(MENSAGEM_F2_FORTIOS_SESSAO_CONCLUIDA)).toBe(
      false,
    );
    expect(
      textoCampanhaVazaSegredo(MENSAGEM_F2_FORTIOS_CLEANUP_CONFIRMADO),
    ).toBe(false);
  });
});
