/**
 * H-F2-M2 / Agente E — unit puro do create-preflight (sem .86, sem kv get).
 * Create factual ≠ GO_REAL_SESSION; EXTERNAL intactos.
 */
import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { DomainError } from "@/lib/api/session.js";
import {
  assertFlagsOtimistasConsistentesCreateF2Fortios,
  assertPrecondsFatuaisCreateF2Fortios,
  avaliarPrecondsFatuaisCreateF2Fortios,
  deviceIdEhUuidF2Fortios,
  F2_FORTIOS_CREATE_EXTERNAL_INTACT,
  F2_FORTIOS_HW_CONTENT_HASH_PINS,
  type F2FortiosCreatePreflightSnapshot,
} from "@/lib/automacao/f2-fortios-create-preflight.js";
import { F2_FORTIOS_LAB_CLASS_HW } from "@/lib/automacao/f2-fortios-prep.js";
import type { F2FortiosLivePrereqInput } from "@/lib/automacao/f2-fortios-live-prerequisites.js";

const DEVICE_UUID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const HW_HASH_IDA =
  F2_FORTIOS_HW_CONTENT_HASH_PINS["lab-fortios-address-object-hw"];
const HW_HASH_RB =
  F2_FORTIOS_HW_CONTENT_HASH_PINS["lab-fortios-address-object-hw-rollback"];
const HASH_DIVERGE = "f".repeat(64);

const liveVerde: F2FortiosLivePrereqInput = {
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
};

const factualPass: F2FortiosCreatePreflightSnapshot = {
  gate_id: "SC-FTG-W",
  go_real_session: false,
  verdict: "PRECHECK_PASS_FACTUAL",
  block_code: null,
  checks: {
    device_id_uuid: true,
    write_alias_cataloged: true,
    write_distinct_from_ro: true,
    binding_lab_class: true,
    hw_homologated_code: true,
    hw_homologated_pg: true,
    playbook_hash_aligned: true,
  },
  external_intact: [...F2_FORTIOS_CREATE_EXTERNAL_INTACT],
  motivos: ["precheck_factual_ok_sem_go_real_session"],
};

function mockTx(opts: {
  write?: { id: string; status: string } | null;
  ro?: { id: string; status: string } | null;
  playbooks?: Array<{
    slug: string;
    content_hash: string;
    homologation_status: string;
    active: boolean;
    lab_only: boolean;
  }> | null;
}): postgres.TransactionSql {
  let credCalls = 0;
  const fn = ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("from credential") && q.includes("alias")) {
      credCalls += 1;
      if (credCalls === 1) {
        return Promise.resolve(
          opts.write === null
            ? []
            : [opts.write ?? { id: "cred-write", status: "ativa" }],
        );
      }
      return Promise.resolve(
        opts.ro === null
          ? []
          : [opts.ro ?? { id: "cred-ro", status: "ativa" }],
      );
    }
    if (q.includes("from automation_playbook")) {
      if (opts.playbooks === null) return Promise.resolve([]);
      return Promise.resolve(
        opts.playbooks ?? [
          {
            slug: "lab-fortios-address-object-hw",
            content_hash: HW_HASH_IDA,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
          {
            slug: "lab-fortios-address-object-hw-rollback",
            content_hash: HW_HASH_RB,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
        ],
      );
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  return fn;
}

describe("f2-fortios-create-preflight (fail-closed, sem vault/Forti)", () => {
  it("deviceIdEhUuidF2Fortios rejeita não-UUID", () => {
    expect(deviceIdEhUuidF2Fortios(DEVICE_UUID)).toBe(true);
    expect(deviceIdEhUuidF2Fortios("d-ftg-not-uuid")).toBe(false);
    expect(deviceIdEhUuidF2Fortios("")).toBe(false);
  });

  it("EXTERNAL intactos e go_real_session sempre false no factual OK", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({}),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.go_real_session).toBe(false);
    expect(snap.verdict).toBe("PRECHECK_PASS_FACTUAL");
    expect(snap.block_code).toBeNull();
    expect(snap.external_intact).toEqual([...F2_FORTIOS_CREATE_EXTERNAL_INTACT]);
    expect(snap.external_intact).toEqual(
      expect.arrayContaining([
        "PENDING_RO_CREDENTIAL_RESEED",
        "PENDING_SOD_EXECUTOR",
        "PENDING_WINDOW_REAPPROVAL",
        "T1422_PG_REPUBLICAR",
      ]),
    );
  });

  it("WRITE ausente → f2_fortios_write_ausente (sem GO)", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({ write: null }),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.verdict).toBe("PRECHECK_FAIL");
    expect(snap.go_real_session).toBe(false);
    expect(snap.block_code).toBe("f2_fortios_write_ausente");
  });

  it("WRITE === RO → f2_fortios_write_ausente (write_igual_ro)", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({
        write: { id: "cred-same", status: "ativa" },
        ro: { id: "cred-same", status: "ativa" },
      }),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.verdict).toBe("PRECHECK_FAIL");
    expect(snap.block_code).toBe("f2_fortios_write_ausente");
    expect(snap.motivos).toContain("write_igual_ro");
    expect(snap.go_real_session).toBe(false);
    expect(snap.external_intact).toEqual([...F2_FORTIOS_CREATE_EXTERNAL_INTACT]);
  });

  it("RO metadata ausente → f2_fortios_write_ausente (≠ reseed EXTERNAL)", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({ ro: null }),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.verdict).toBe("PRECHECK_FAIL");
    expect(snap.block_code).toBe("f2_fortios_write_ausente");
    expect(snap.motivos).toContain("alias_ro_ausente_metadata");
    // Create não inventa PENDING_RO_CREDENTIAL_RESEED — EXTERNAL intacto.
    expect(snap.external_intact).toContain("PENDING_RO_CREDENTIAL_RESEED");
    expect(snap.go_real_session).toBe(false);
  });

  it("HW no PG não homologado → PENDING_HW_HOMOLOGATION", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({
        playbooks: [
          {
            slug: "lab-fortios-address-object-hw",
            content_hash: HW_HASH_IDA,
            homologation_status: "rascunho",
            active: true,
            lab_only: true,
          },
          {
            slug: "lab-fortios-address-object-hw-rollback",
            content_hash: HW_HASH_RB,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
        ],
      }),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.block_code).toBe("PENDING_HW_HOMOLOGATION");
    expect(snap.go_real_session).toBe(false);
  });

  it("hash PG ≠ pin → PRECHECK_PLAYBOOK_HASH_DIVERGE", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({
        playbooks: [
          {
            slug: "lab-fortios-address-object-hw",
            content_hash: HASH_DIVERGE,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
          {
            slug: "lab-fortios-address-object-hw-rollback",
            content_hash: HW_HASH_RB,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
        ],
      }),
      DEVICE_UUID,
      { lab_class: F2_FORTIOS_LAB_CLASS_HW },
    );
    expect(snap.verdict).toBe("PRECHECK_FAIL");
    expect(snap.block_code).toBe("PRECHECK_PLAYBOOK_HASH_DIVERGE");
    expect(snap.go_real_session).toBe(false);
  });

  it("lab_class inválido → alvo_nao_laboratorio", async () => {
    const snap = await avaliarPrecondsFatuaisCreateF2Fortios(
      mockTx({}),
      DEVICE_UUID,
      { lab_class: "lab_routeros_vlan" },
    );
    expect(snap.block_code).toBe("alvo_nao_laboratorio");
    expect(snap.go_real_session).toBe(false);
  });

  it("assertFlags: claimGo ou optimistic liveVerde (GO) → f2_fortios_go_implicito_proibido", () => {
    expect(() =>
      assertFlagsOtimistasConsistentesCreateF2Fortios(factualPass, null, true),
    ).toThrow(DomainError);
    try {
      assertFlagsOtimistasConsistentesCreateF2Fortios(
        factualPass,
        liveVerde,
        false,
      );
      expect.unreachable("deveria rejeitar GO otimista");
    } catch (e) {
      expect(e).toMatchObject({
        status: 409,
        code: "f2_fortios_go_implicito_proibido",
      });
    }
  });

  it("assertFlags: optimistic hash true não mascara factual diverge", () => {
    const factualFail: F2FortiosCreatePreflightSnapshot = {
      ...factualPass,
      verdict: "PRECHECK_FAIL",
      block_code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      checks: { ...factualPass.checks, playbook_hash_aligned: false },
    };
    try {
      assertFlagsOtimistasConsistentesCreateF2Fortios(factualFail, {
        ...liveVerde,
        // força PRECHECK_FAIL no avaliador live (sem GO) + flag otimista de hash
        playbookHashAligned: true,
        sodExecutorDistinct: false,
      });
      expect.unreachable("deveria rejeitar hash otimista");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect(e).toMatchObject({
        status: 409,
        code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      });
    }
  });

  it("assertFlags: optimistic WRITE true não mascara alias WRITE ausente", () => {
    const factualFail: F2FortiosCreatePreflightSnapshot = {
      ...factualPass,
      verdict: "PRECHECK_FAIL",
      block_code: "f2_fortios_write_ausente",
      checks: {
        ...factualPass.checks,
        write_alias_cataloged: false,
        write_distinct_from_ro: false,
        // HW/hash factuais OK — só WRITE falha, para não mascarar com HW.
        hw_homologated_pg: true,
        playbook_hash_aligned: true,
      },
    };
    try {
      assertFlagsOtimistasConsistentesCreateF2Fortios(factualFail, {
        ...liveVerde,
        writeCredentialPresent: true,
        sodExecutorDistinct: false,
      });
      expect.unreachable("deveria rejeitar WRITE otimista");
    } catch (e) {
      expect(e).toMatchObject({
        status: 409,
        code: "f2_fortios_write_ausente",
      });
    }
  });

  it("assertPreconds: falha factual lança DomainError 409", async () => {
    await expect(
      assertPrecondsFatuaisCreateF2Fortios(
        mockTx({ write: null }),
        DEVICE_UUID,
        { lab_class: F2_FORTIOS_LAB_CLASS_HW },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "f2_fortios_write_ausente",
    });
  });

  it("assertPreconds: device_id não-UUID → 400 requisicao_malformada", async () => {
    await expect(
      assertPrecondsFatuaisCreateF2Fortios(
        mockTx({}),
        "d-ftg-not-uuid",
        { lab_class: F2_FORTIOS_LAB_CLASS_HW },
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: "requisicao_malformada",
    });
  });
});
