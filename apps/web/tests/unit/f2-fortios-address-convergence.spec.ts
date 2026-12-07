import { describe, expect, it } from "vitest";
import {
  avaliarConvergenciaAddressF2Fortios,
  classificarMutacaoAddressF2Fortios,
  F2_FORTIOS_ADDRESS_SIM_DETAILS,
} from "@/lib/automacao/f2-fortios-address-convergence.js";
import { avaliarCleanupF2Fortios } from "@/lib/automacao/f2-fortios-cleanup-precheck.js";
import { avaliarPreRequisitosLiveF2Fortios } from "@/lib/automacao/f2-fortios-live-prerequisites.js";
import { assertVdomNaF2Fortios } from "@/lib/automacao/f2-fortios-address-precheck.js";

const MARKER = "netops-f2:corr-lab-f2-d1";
const NAME = "netops-lab-d1-addr";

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

describe("f2-fortios-address-convergence (present/absent)", () => {
  it("post_create present + ownership → convergente", () => {
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_create",
        httpStatus: 200,
        results: [{ name: NAME, comment: `lab ${MARKER}`, subnet: "203.0.113.10 255.255.255.255" }],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }),
    ).toEqual({ ok: true, codigo: "pos_checagem_convergente_fortios_address" });
  });

  it("post_create 404 / ownership ausente → diverge", () => {
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_create",
        httpStatus: 404,
        results: [],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }),
    ).toMatchObject({
      ok: false,
      codigo: "pos_checagem_divergente_fortios_address_object",
    });
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_create",
        httpStatus: 200,
        results: [{ name: NAME, comment: "sim-drift-sem-ownership" }],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }).ok,
    ).toBe(false);
  });

  it("prefixo de token não é ownership (ab.cd ≠ ab.cd-EXTRA)", () => {
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_create",
        httpStatus: 200,
        results: [{ name: NAME, comment: `${MARKER}-EXTRA` }],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }),
    ).toMatchObject({
      ok: false,
      codigo: "pos_checagem_divergente_fortios_address_object",
      motivos: ["ownership_ausente_ou_divergente"],
    });
  });

  it("HTTP 200 com detail de erro não é create convergente", () => {
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { applied: true, detail: "falha_simulada_fortios" },
      }),
    ).toMatchObject({ ok: false, kind: "unknown" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { idempotent: true, detail: "ownership_marker_divergente" },
      }),
    ).toMatchObject({ ok: false, kind: "ownership_incorrect" });
  });

  it("post_rollback absent → convergente; residual → rollback_nao_convergiu", () => {
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_rollback",
        httpStatus: 404,
        results: [],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }),
    ).toEqual({ ok: true, codigo: "pos_checagem_convergente_fortios_address" });
    expect(
      avaliarConvergenciaAddressF2Fortios({
        phase: "post_rollback",
        httpStatus: 200,
        results: [{ name: NAME, comment: MARKER }],
        expectedName: NAME,
        ownershipMarker: MARKER,
      }),
    ).toMatchObject({
      ok: false,
      codigo: "rollback_nao_convergiu_fortios_address_object",
    });
  });
});

describe("f2-fortios scenario matrix (cofre / SoD / janela / cleanup / drift)", () => {
  it.each([
    {
      label: "cofre ausente",
      patch: { vaultAvailable: false },
      block: "PRECHECK_RO_VAULT_UNAVAILABLE",
    },
    {
      label: "SoD",
      patch: { sodExecutorDistinct: false },
      block: "PENDING_SOD_EXECUTOR",
    },
    {
      label: "janela",
      patch: { windowValid: false },
      block: "PENDING_WINDOW_REAPPROVAL",
    },
    {
      label: "TLS/HI bloqueada",
      patch: { hostIdentityOk: false },
      block: "PRECHECK_HOST_IDENTITY_DRIFT",
    },
    {
      label: "conectividade TLS falha",
      patch: { connectivityOk: false },
      block: "PRECHECK_CONNECTIVITY_FAIL",
    },
    {
      label: "hash diverge",
      patch: { playbookHashAligned: false },
      block: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
    },
    {
      label: "objeto já existente / conflito nome",
      patch: { objectPrecheckOk: false },
      block: "PRECHECK_OBJECT_CONFLICT",
    },
  ] as const)("$label → $block fail-closed", ({ patch, block }) => {
    const r = avaliarPreRequisitosLiveF2Fortios({ ...liveVerde, ...patch });
    expect(r.verdict).toBe("PRECHECK_FAIL");
    expect(r.blockCode).toBe(block);
    expect(r.sessionState).toBe("PRECHECK_BLOCKED");
  });

  it("classifica cenários simulador address (idempotente · conflito · policy · TLS/HI)", () => {
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { applied: true, idempotent: true },
      }),
    ).toEqual({ ok: true, kind: "idempotent" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 409,
        body: { detail: "address_ownership_conflict" },
      }),
    ).toEqual({
      ok: false,
      kind: "name_conflict",
      detail: "address_ownership_conflict",
    });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 403,
        body: { detail: "ownership_marker_divergente" },
      }).kind,
    ).toBe("ownership_incorrect");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 409,
        body: { detail: "address_vinculado_a_policy" },
      }),
    ).toEqual({
      ok: false,
      kind: "policy_bound",
      detail: "address_vinculado_a_policy",
    });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { absent: true, deleted: false },
      }),
    ).toEqual({ ok: true, kind: "absent" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 403,
        body: { detail: "tls_hi_bloqueada" },
      }).kind,
    ).toBe("tls_hi_blocked");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 401,
        body: { detail: "token inválido" },
      }).kind,
    ).toBe("auth_401");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 403,
        body: { detail: "sem_permissao_escrita_address" },
      }).kind,
    ).toBe("auth_403");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 504,
        body: { detail: "timeout_simulado_fortios" },
      }).kind,
    ).toBe("timeout");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 500,
        body: { detail: "falha_simulada_fortios" },
      }).kind,
    ).toBe("server_error");
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: null,
      }),
    ).toEqual({ ok: false, kind: "malformed", detail: "corpo_malformado" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: [],
      }),
    ).toEqual({ ok: false, kind: "malformed", detail: "corpo_malformado" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: {},
      }),
    ).toEqual({ ok: false, kind: "unknown" });
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { detail: "falha_simulada_fortios" },
      }).ok,
    ).toBe(false);
    expect(
      classificarMutacaoAddressF2Fortios({
        httpStatus: 200,
        body: { applied: true },
      }),
    ).toEqual({ ok: true, kind: "applied" });
    expect(F2_FORTIOS_ADDRESS_SIM_DETAILS).toContain("address_vinculado_a_policy");
    expect(F2_FORTIOS_ADDRESS_SIM_DETAILS).toContain("tls_hi_bloqueada");
  });

  it("VDOM N/A no path address_object", () => {
    expect(assertVdomNaF2Fortios(undefined).ok).toBe(true);
    expect(assertVdomNaF2Fortios("N/A")).toEqual({ ok: true, vdom: "N/A" });
    expect(assertVdomNaF2Fortios("root").ok).toBe(false);
  });

  it("cleanup residual pós-interrupt fail-closed", () => {
    const r = avaliarCleanupF2Fortios({
      sessionActiveCount: 0,
      writeDevicesBound: 0,
      nftTagCount82: 0,
      nftTagCount81: 2,
      deviceInstallationAllowlistLen: 0,
      interrupted: true,
    });
    expect(r.ok).toBe(false);
    expect(r.codigo).toBe("CLEANUP_INCOMPLETE_AFTER_INTERRUPT");
  });

  it("allowlist residual e WRITE bind residual → CLEANUP_INCOMPLETE", () => {
    const allowlist = avaliarCleanupF2Fortios({
      sessionActiveCount: 0,
      writeDevicesBound: 0,
      nftTagCount82: 0,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 1,
      interrupted: false,
    });
    expect(allowlist.ok).toBe(false);
    expect(allowlist.codigo).toBe("CLEANUP_INCOMPLETE");
    expect(allowlist.motivos).toContain("device_allowlist_residual");

    const writeBind = avaliarCleanupF2Fortios({
      sessionActiveCount: 0,
      writeDevicesBound: 1,
      nftTagCount82: 0,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 0,
      interrupted: false,
    });
    expect(writeBind.ok).toBe(false);
    expect(writeBind.codigo).toBe("CLEANUP_INCOMPLETE");
    expect(writeBind.motivos).toContain("write_bind_residual");
  });

  it("falha ida (post_create diverge) e rollback residual fail-closed", () => {
    const ida = avaliarConvergenciaAddressF2Fortios({
      phase: "post_create",
      httpStatus: 404,
      results: [],
      expectedName: NAME,
      ownershipMarker: MARKER,
    });
    expect(ida).toMatchObject({
      ok: false,
      codigo: "pos_checagem_divergente_fortios_address_object",
    });
    const rb = avaliarConvergenciaAddressF2Fortios({
      phase: "post_rollback",
      httpStatus: 200,
      results: [{ name: NAME, comment: MARKER }],
      expectedName: NAME,
      ownershipMarker: MARKER,
    });
    expect(rb).toMatchObject({
      ok: false,
      codigo: "rollback_nao_convergiu_fortios_address_object",
    });
  });

  it("create present vs drift ownership no avaliador", () => {
    const present = avaliarConvergenciaAddressF2Fortios({
      phase: "post_create",
      httpStatus: 200,
      results: [{ name: NAME, comment: MARKER }],
      expectedName: NAME,
      ownershipMarker: MARKER,
    });
    const drift = avaliarConvergenciaAddressF2Fortios({
      phase: "post_create",
      httpStatus: 200,
      results: [{ name: NAME, comment: "sim-drift-sem-ownership" }],
      expectedName: NAME,
      ownershipMarker: MARKER,
    });
    expect(present.ok).toBe(true);
    expect(drift.ok).toBe(false);
  });

  it("cleanup após erro: residual WRITE/nft impede PASS (fail-closed)", () => {
    const aposErro = avaliarCleanupF2Fortios({
      sessionActiveCount: 0,
      writeDevicesBound: 1,
      nftTagCount82: 1,
      nftTagCount81: 0,
      deviceInstallationAllowlistLen: 0,
      interrupted: false,
    });
    expect(aposErro.ok).toBe(false);
    expect(aposErro.codigo).toBe("CLEANUP_INCOMPLETE");
    expect(aposErro.motivos).toEqual(
      expect.arrayContaining(["write_bind_residual", "nft_tags_82_residual"]),
    );
  });
});
