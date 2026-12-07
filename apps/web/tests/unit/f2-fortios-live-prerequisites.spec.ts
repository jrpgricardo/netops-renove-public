import { describe, expect, it } from "vitest";
import type { F2FortiosCleanupSnapshot } from "@/lib/automacao/f2-fortios-cleanup-precheck.js";
import {
  avaliarDevReadinessF2Fortios,
  avaliarPreRequisitosLiveF2Fortios,
  ehGoRealSessionF2Fortios,
  podeIniciarExecucaoF2Fortios,
  podePassarComCleanup,
  transicionarSessaoF2Fortios,
} from "@/lib/automacao/f2-fortios-live-prerequisites.js";

const liveVerde = {
  roCredentialOperational: true,
  writeCredentialPresent: true,
  sodExecutorDistinct: true,
  windowValid: true,
  hostIdentityOk: true,
  objectPrecheckOk: true,
  connectivityOk: true,
  hwHomologated: true,
  vaultAvailable: true,
  sessionNotExpired: true,
  playbookHashAligned: true,
} as const;

const cleanupLimpo: F2FortiosCleanupSnapshot = {
  sessionActiveCount: 0,
  writeDevicesBound: 0,
  nftTagCount82: 0,
  nftTagCount81: 0,
  deviceInstallationAllowlistLen: 0,
  interrupted: false,
};

describe("f2-fortios-live-prerequisites", () => {
  it("GO_REAL_SESSION somente com todos os pré-requisitos", () => {
    const r = avaliarPreRequisitosLiveF2Fortios(liveVerde);
    expect(r.verdict).toBe("GO_REAL_SESSION");
    expect(r.blockCode).toBeNull();
    expect(r.sessionState).toBe("GO_REAL_SESSION");
    expect(ehGoRealSessionF2Fortios(r.verdict)).toBe(true);
    expect(ehGoRealSessionF2Fortios("PRECHECK_PASS")).toBe(false);
  });

  it("PENDING_RO_CREDENTIAL_RESEED quando cofre RO não operacional", () => {
    const r = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      roCredentialOperational: false,
    });
    expect(r.verdict).toBe("PRECHECK_FAIL");
    expect(r.blockCode).toBe("PENDING_RO_CREDENTIAL_RESEED");
    expect(r.sessionState).toBe("PRECHECK_BLOCKED");
    expect(r.passosHumanosRestantes.length).toBeGreaterThan(0);
  });

  it("PRECHECK_RO_VAULT_UNAVAILABLE precede reseed", () => {
    const r = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      vaultAvailable: false,
      roCredentialOperational: false,
    });
    expect(r.blockCode).toBe("PRECHECK_RO_VAULT_UNAVAILABLE");
  });

  it("PRECHECK_SESSION_EXPIRED e PRECHECK_PLAYBOOK_HASH_DIVERGE", () => {
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        sessionNotExpired: false,
      }).blockCode,
    ).toBe("PRECHECK_SESSION_EXPIRED");
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        playbookHashAligned: false,
      }).blockCode,
    ).toBe("PRECHECK_PLAYBOOK_HASH_DIVERGE");
  });

  it("PENDING_SOD_EXECUTOR quando executor não distinto", () => {
    const r = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      sodExecutorDistinct: false,
    });
    expect(r.blockCode).toBe("PENDING_SOD_EXECUTOR");
  });

  it("PENDING_WINDOW_REAPPROVAL quando janela inválida", () => {
    const r = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      windowValid: false,
    });
    expect(r.blockCode).toBe("PENDING_WINDOW_REAPPROVAL");
  });

  it("precedência: vault → SoD → janela → sessão expirada (fail-closed)", () => {
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        vaultAvailable: false,
        sodExecutorDistinct: false,
        windowValid: false,
        sessionNotExpired: false,
      }).blockCode,
    ).toBe("PRECHECK_RO_VAULT_UNAVAILABLE");
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        sodExecutorDistinct: false,
        windowValid: false,
        sessionNotExpired: false,
      }).blockCode,
    ).toBe("PENDING_SOD_EXECUTOR");
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        windowValid: false,
        sessionNotExpired: false,
      }).blockCode,
    ).toBe("PENDING_WINDOW_REAPPROVAL");
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        sessionNotExpired: false,
      }).blockCode,
    ).toBe("PRECHECK_SESSION_EXPIRED");
  });

  it("PRECHECK_HOST_IDENTITY_DRIFT tem precedência sobre RO", () => {
    const r = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      hostIdentityOk: false,
      roCredentialOperational: false,
    });
    expect(r.blockCode).toBe("PRECHECK_HOST_IDENTITY_DRIFT");
  });

  it("PRECHECK_OBJECT_CONFLICT e CONNECTIVITY_FAIL", () => {
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        objectPrecheckOk: false,
      }).blockCode,
    ).toBe("PRECHECK_OBJECT_CONFLICT");
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        connectivityOk: false,
      }).blockCode,
    ).toBe("PRECHECK_CONNECTIVITY_FAIL");
  });

  it("PENDING_HW_HOMOLOGATION quando HW não homologado", () => {
    expect(
      avaliarPreRequisitosLiveF2Fortios({
        ...liveVerde,
        hwHomologated: false,
      }).blockCode,
    ).toBe("PENDING_HW_HOMOLOGATION");
  });

  it("transições de sessão fail-closed", () => {
    expect(transicionarSessaoF2Fortios("PREPARED", "GO_REAL_SESSION")).toEqual({
      ok: true,
      state: "GO_REAL_SESSION",
    });
    expect(transicionarSessaoF2Fortios("PREPARED", "EXECUTING")).toEqual({
      ok: false,
      codigo: "f2_fortios_transicao_invalida",
    });
    expect(transicionarSessaoF2Fortios("GO_REAL_SESSION", "EXECUTING")).toEqual(
      {
        ok: true,
        state: "EXECUTING",
      },
    );
    // EXECUTING→PASS sem snapshot → CLEANUP_INCOMPLETE (fail-closed).
    expect(transicionarSessaoF2Fortios("EXECUTING", "PASS")).toEqual({
      ok: false,
      codigo: "CLEANUP_INCOMPLETE",
    });
    expect(
      transicionarSessaoF2Fortios("EXECUTING", "PASS", {
        cleanup: cleanupLimpo,
      }),
    ).toEqual({ ok: true, state: "PASS" });
    expect(transicionarSessaoF2Fortios("PASS", "EXECUTING").ok).toBe(false);
    expect(podeIniciarExecucaoF2Fortios("GO_REAL_SESSION")).toBe(true);
    expect(podeIniciarExecucaoF2Fortios("PRECHECK_BLOCKED")).toBe(false);
  });

  it("EXECUTING→PASS exige cleanup completo (H-F2-L2)", () => {
    expect(podePassarComCleanup(undefined)).toBe(false);
    expect(podePassarComCleanup(null)).toBe(false);
    expect(podePassarComCleanup(cleanupLimpo)).toBe(true);

    expect(
      transicionarSessaoF2Fortios("EXECUTING", "PASS", {
        cleanup: { ...cleanupLimpo, nftTagCount82: 1 },
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE" });

    expect(
      transicionarSessaoF2Fortios("EXECUTING", "PASS", {
        cleanup: {
          ...cleanupLimpo,
          interrupted: true,
          nftTagCount81: 2,
        },
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE_AFTER_INTERRUPT" });

    // Sem cleanup: preferir ROLLBACK_REQUIRED (arco permitido sem snapshot).
    expect(
      transicionarSessaoF2Fortios("EXECUTING", "ROLLBACK_REQUIRED"),
    ).toEqual({ ok: true, state: "ROLLBACK_REQUIRED" });

    // ROLLBACK_REQUIRED→PASS também exige cleanup completo.
    expect(transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS")).toEqual({
      ok: false,
      codigo: "CLEANUP_INCOMPLETE",
    });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: cleanupLimpo,
      }),
    ).toEqual({ ok: true, state: "PASS" });
  });

  it("falha ida→rollback: WRITE residual pós-rollback bloqueia PASS", () => {
    expect(
      transicionarSessaoF2Fortios("EXECUTING", "ROLLBACK_REQUIRED"),
    ).toEqual({ ok: true, state: "ROLLBACK_REQUIRED" });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "PASS", {
        cleanup: { ...cleanupLimpo, writeDevicesBound: 1 },
      }),
    ).toEqual({ ok: false, codigo: "CLEANUP_INCOMPLETE" });
    expect(
      transicionarSessaoF2Fortios("ROLLBACK_REQUIRED", "ABORTED"),
    ).toEqual({ ok: true, state: "ABORTED" });
  });

  it("DEV_READY_PENDING_LIVE_PREREQUISITES com código verde e live bloqueado", () => {
    const live = avaliarPreRequisitosLiveF2Fortios({
      ...liveVerde,
      roCredentialOperational: false,
    });
    const d = avaliarDevReadinessF2Fortios({
      simTestsGreen: true,
      unitContractGreen: true,
      hwStructureHomologated: true,
      live,
    });
    expect(d.verdict).toBe("DEV_READY_PENDING_LIVE_PREREQUISITES");
    expect(d.liveBlocked).toBe(true);
    expect(d.blockCode).toBe("PENDING_RO_CREDENTIAL_RESEED");
  });

  it("DEV_BLOCKED_BY_CODE_ISSUE se sim/unit falharem", () => {
    const live = avaliarPreRequisitosLiveF2Fortios(liveVerde);
    const d = avaliarDevReadinessF2Fortios({
      simTestsGreen: false,
      unitContractGreen: true,
      hwStructureHomologated: true,
      live,
    });
    expect(d.verdict).toBe("DEV_BLOCKED_BY_CODE_ISSUE");
  });
});
