import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import { DomainError } from "../../lib/api/session.js";
import {
  F2_FORTIOS_ALIAS_RO,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_LAB_CLASS,
  F2_FORTIOS_RO_ALIAS,
  F2_FORTIOS_WRITE_ALIAS,
  bindF2FortiosWriteCredential,
  bindWrite,
  restoreF2FortiosRoCredential,
  restoreFortiNaoPodeConfirmar,
  restoreRo,
  withF2FortiosWriteBinding,
} from "../../lib/automacao/f2-fortios-write-binding.js";

const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-1", environmentId: "env-1" };

const DEVICE_ID = "11111111-1111-4111-8111-111111111111";
const RO_ID = "22222222-2222-4222-8222-222222222222";
const WRITE_ID = "33333333-3333-4333-8333-333333333333";

type Handler = (q: string, values: unknown[]) => unknown;

function txQue(handler: Handler): postgres.TransactionSql {
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    return Promise.resolve(handler(q, values));
  }) as unknown as postgres.TransactionSql;
}

function isDeviceLoad(q: string): boolean {
  return (
    q.includes("from device")
    && q.includes("validation_state")
    && !q.includes("left join")
    && !q.includes("as credential_alias")
  );
}

function isCredByAlias(q: string): boolean {
  return q.includes("from credential") && q.includes("alias =") && !q.includes("from device");
}

function isCredById(q: string): boolean {
  return (
    q.includes("from credential")
    && q.includes("where id =")
    && !q.includes("from device")
  );
}

function isPostCheck(q: string): boolean {
  return q.includes("left join credential k");
}

function deviceRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: DEVICE_ID,
    name: "fortigate-lab",
    management_address: "lab-forti.example",
    platform_id: "fortios",
    credential_id: RO_ID,
    credential_alias: F2_FORTIOS_ALIAS_RO,
    validation_state: "validated",
    ...overrides,
  };
}

describe("f2-fortios-write-binding", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("bindWrite: device ausente e restore_deixou_write", async () => {
    const tx404 = txQue(() => []);
    await expect(bindWrite(tx404, scope, "u1", "c", DEVICE_ID)).rejects.toMatchObject({
      code: "dispositivo_nao_encontrado",
    });

    const txRestoreBad = txQue((q) => {
      if (isDeviceLoad(q)) {
        return [deviceRow({
          credential_id: WRITE_ID,
          credential_alias: F2_FORTIOS_ALIAS_WRITE,
        })];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE }];
      }
      return [];
    });
    await expect(
      restoreRo(txRestoreBad, scope, "u1", "c", DEVICE_ID, RO_ID),
    ).rejects.toMatchObject({ code: "restore_deixou_write_como_primary" });
  });

  it("bindWrite sucesso: aponta WRITE, sem validation_required, audita", async () => {
    let currentCred = RO_ID;
    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: currentCred,
            credential_alias:
              currentCred === WRITE_ID
                ? F2_FORTIOS_ALIAS_WRITE
                : F2_FORTIOS_ALIAS_RO,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        if (alias === F2_FORTIOS_ALIAS_RO) {
          return [{ id: RO_ID, alias, status: "ativa" }];
        }
        return [];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device") && q.includes("credential_id")) {
        expect(q).not.toMatch(/validation_state/);
        currentCred = String(values[0]);
        return [{ id: DEVICE_ID }];
      }
      return [];
    });

    const r = await bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID);
    expect(r.previousCredentialId).toBe(RO_ID);
    expect(r.writeCredentialId).toBe(WRITE_ID);
    expect(currentCred).toBe(WRITE_ID);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "device.lab_write_binding",
        params: expect.objectContaining({
          phase: "bind_write",
          credential_alias: F2_FORTIOS_ALIAS_WRITE,
        }) as Record<string, unknown>,
      }),
    );
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "device.f2_fortios_write_bind",
        params: expect.objectContaining({
          from_alias: F2_FORTIOS_ALIAS_RO,
          to_alias: F2_FORTIOS_ALIAS_WRITE,
        }) as Record<string, unknown>,
      }),
    );
  });

  it("bindWrite falha se WRITE ausente", async () => {
    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) return [deviceRow()];
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        return String(values[0]) === F2_FORTIOS_ALIAS_WRITE
          ? []
          : [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      return [];
    });
    await expect(bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID)).rejects.toMatchObject({
      status: 422,
      code: "credencial_write_ausente",
    } satisfies Partial<DomainError>);
  });

  it("bindWrite falha se WRITE === RO", async () => {
    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) return [deviceRow()];
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        return [{ id: RO_ID, alias: String(values[0]), status: "ativa" }];
      }
      return [];
    });
    await expect(bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID)).rejects.toMatchObject({
      code: "credencial_write_igual_ro",
    });
  });

  it("bindWrite falha se plataforma ≠ fortios", async () => {
    const tx = txQue((q) => {
      if (isDeviceLoad(q)) return [deviceRow({ platform_id: "ios-xe" })];
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "x" }];
      }
      return [];
    });
    await expect(bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID)).rejects.toMatchObject({
      code: "plataforma_nao_fortios",
    });
  });

  it("bindWrite falha sem binding lab_fortios_address_object", async () => {
    const tx = txQue((q) => {
      if (isDeviceLoad(q)) return [deviceRow()];
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: "lab_cml_iosxe_vlan", inventory_name: "x" }];
      }
      return [];
    });
    await expect(bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID)).rejects.toMatchObject({
      code: "alvo_nao_laboratorio_fortios",
    });
  });

  it("bindWrite recusa duas classes ativas antes de apontar a credencial", async () => {
    const tx = txQue((q) => {
      if (isDeviceLoad(q)) return [deviceRow()];
      if (q.includes("automation_inventory_binding")) {
        return [
          { lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "x" },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb" },
        ];
      }
      if (q.includes("update device")) {
        throw new Error("credencial não deve ser apontada");
      }
      return [];
    });
    await expect(bindWrite(tx, scope, "u1", "corr-1", DEVICE_ID)).rejects.toMatchObject({
      status: 409,
      code: "binding_lab_ambiguo",
    });
  });

  it("restoreRo restaura RO e recusa se alias ≠ RO", async () => {
    const txOk = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [deviceRow({
          credential_id: WRITE_ID,
          credential_alias: F2_FORTIOS_ALIAS_WRITE,
        })];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        expect(String(values[0])).toBe(RO_ID);
        expect(q).not.toMatch(/validation_state/);
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: RO_ID, alias: F2_FORTIOS_ALIAS_RO }];
      }
      return [];
    });
    const r = await restoreRo(txOk, scope, "u1", "corr-2", DEVICE_ID, RO_ID);
    expect(r.restoredCredentialId).toBe(RO_ID);
    expect(audit).toHaveBeenCalledWith(
      txOk,
      scope,
      expect.objectContaining({
        action: "device.f2_fortios_write_restore",
        params: expect.objectContaining({
          restored_alias: F2_FORTIOS_ALIAS_RO,
        }) as Record<string, unknown>,
      }),
    );

    const txBad = txQue((q) => {
      if (isDeviceLoad(q)) {
        return [deviceRow({
          credential_id: WRITE_ID,
          credential_alias: F2_FORTIOS_ALIAS_WRITE,
        })];
      }
      if (isCredById(q)) {
        return [{ id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE, status: "ativa" }];
      }
      return [];
    });
    await expect(
      restoreRo(txBad, scope, "u1", "corr-2", DEVICE_ID, WRITE_ID),
    ).rejects.toMatchObject({ code: "restore_nao_e_alias_ro" });
  });

  it("withF2FortiosWriteBinding: sucesso restaura no finally", async () => {
    let phase: "ro" | "write" = "ro";
    const order: string[] = [];

    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: phase === "ro" ? RO_ID : WRITE_ID,
            credential_alias:
              phase === "ro" ? F2_FORTIOS_ALIAS_RO : F2_FORTIOS_ALIAS_WRITE,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        const next = String(values[0]);
        phase = next === WRITE_ID ? "write" : "ro";
        order.push(`update:${phase}`);
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: RO_ID, alias: F2_FORTIOS_ALIAS_RO }];
      }
      return [];
    });

    const out = await withF2FortiosWriteBinding(
      tx,
      scope,
      "u1",
      "corr-3",
      DEVICE_ID,
      async (bound) => {
        await Promise.resolve();
        order.push("fn");
        expect(bound.writeCredentialId).toBe(WRITE_ID);
        expect(phase).toBe("write");
        return "ok";
      },
    );
    expect(out).toBe("ok");
    expect(order).toEqual(["update:write", "fn", "update:ro"]);
    expect(phase).toBe("ro");
  });

  it("bindWrite: device sem credencial / RO ausente / já WRITE / não-RO", async () => {
    const txSemCred = txQue((q) => {
      if (isDeviceLoad(q)) return [deviceRow({ credential_id: null })];
      return [];
    });
    await expect(bindWrite(txSemCred, scope, "u1", "c", DEVICE_ID)).rejects.toMatchObject({
      code: "device_sem_credencial",
    });

    const txSemRo = txQue((q, values) => {
      if (isDeviceLoad(q)) return [deviceRow()];
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        return String(values[0]) === F2_FORTIOS_ALIAS_WRITE
          ? [{ id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE, status: "ativa" }]
          : [];
      }
      return [];
    });
    await expect(bindWrite(txSemRo, scope, "u1", "c", DEVICE_ID)).rejects.toMatchObject({
      code: "credencial_ro_ausente",
    });

    const txJaWrite = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [deviceRow({
          credential_id: WRITE_ID,
          credential_alias: F2_FORTIOS_ALIAS_WRITE,
        })];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE, status: "ativa" }];
      }
      return [];
    });
    await expect(bindWrite(txJaWrite, scope, "u1", "c", DEVICE_ID)).rejects.toMatchObject({
      code: "device_ja_apontando_write",
    });

    const OTHER = "44444444-4444-4444-8444-444444444444";
    const txNaoRo = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [deviceRow({ credential_id: OTHER, credential_alias: "outro-alias" })];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: OTHER, alias: "outro-alias", status: "ativa" }];
      }
      return [];
    });
    await expect(bindWrite(txNaoRo, scope, "u1", "c", DEVICE_ID)).rejects.toMatchObject({
      code: "device_credencial_nao_e_ro",
    });
  });

  it("aliases estáveis e wrappers bindF2/restoreF2 + AggregateError", async () => {
    expect(F2_FORTIOS_WRITE_ALIAS).toBe(F2_FORTIOS_ALIAS_WRITE);
    expect(F2_FORTIOS_RO_ALIAS).toBe(F2_FORTIOS_ALIAS_RO);
    expect(F2_FORTIOS_ALIAS_WRITE).toBe("fortigate-lab-write");
    expect(F2_FORTIOS_ALIAS_RO).toBe("fortigate-lab-ro");

    let phase: "ro" | "write" = "ro";
    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: phase === "ro" ? RO_ID : WRITE_ID,
            credential_alias:
              phase === "ro" ? F2_FORTIOS_ALIAS_RO : F2_FORTIOS_ALIAS_WRITE,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        const next = String(values[0]);
        phase = next === WRITE_ID ? "write" : "ro";
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: RO_ID, alias: F2_FORTIOS_ALIAS_RO }];
      }
      return [];
    });

    const snap = await bindF2FortiosWriteCredential(tx, scope, "u1", DEVICE_ID, "corr-w");
    expect(snap.writeCredentialId).toBe(WRITE_ID);
    expect(snap.previousAlias).toBe(F2_FORTIOS_ALIAS_RO);
    phase = "write";
    const restored = await restoreF2FortiosRoCredential(
      tx,
      scope,
      "u1",
      snap,
      "corr-w",
    );
    expect(restored.alias).toBe(F2_FORTIOS_ALIAS_RO);

    phase = "ro";
    let restoreCalls = 0;
    const txAgg = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: phase === "ro" ? RO_ID : WRITE_ID,
            credential_alias:
              phase === "ro" ? F2_FORTIOS_ALIAS_RO : F2_FORTIOS_ALIAS_WRITE,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        if (restoreCalls > 0) {
          return [{ id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        const next = String(values[0]);
        phase = next === WRITE_ID ? "write" : "ro";
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        restoreCalls += 1;
        return [{ credential_id: WRITE_ID, alias: F2_FORTIOS_ALIAS_WRITE }];
      }
      return [];
    });

    await expect(
      withF2FortiosWriteBinding(txAgg, scope, "u1", "corr-agg", DEVICE_ID, async () => {
        await Promise.resolve();
        throw new Error("fn_boom");
      }),
    ).rejects.toBeInstanceOf(AggregateError);

    phase = "ro";
    const txNonErr = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: phase === "ro" ? RO_ID : WRITE_ID,
            credential_alias:
              phase === "ro" ? F2_FORTIOS_ALIAS_RO : F2_FORTIOS_ALIAS_WRITE,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        const next = String(values[0]);
        phase = next === WRITE_ID ? "write" : "ro";
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: RO_ID, alias: F2_FORTIOS_ALIAS_RO }];
      }
      return [];
    });
    await expect(
      withF2FortiosWriteBinding(txNonErr, scope, "u1", "corr-ne", DEVICE_ID, async () => {
        await Promise.resolve();
        // Exercita ramo não-Error em withF2FortiosWriteBinding (mensagem canônica).
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- proposital: não-Error
        throw "not-an-error";
      }),
    ).rejects.toThrow("f2_fortios_write_binding_fn_falhou");
  });

  it("restore que ainda vê WRITE não pode ser confirmado na transação", () => {
    expect(
      restoreFortiNaoPodeConfirmar(
        new DomainError(500, "restore_deixou_write_como_primary"),
      ),
    ).toBe(true);
    expect(
      restoreFortiNaoPodeConfirmar(new DomainError(500, "restore_alias_inesperado")),
    ).toBe(true);
    expect(
      restoreFortiNaoPodeConfirmar(new DomainError(422, "credencial_ro_restore_invalida")),
    ).toBe(true);
    expect(
      restoreFortiNaoPodeConfirmar(new DomainError(422, "restore_nao_e_alias_ro")),
    ).toBe(true);
    expect(
      restoreFortiNaoPodeConfirmar(new DomainError(409, "device_ja_apontando_write")),
    ).toBe(false);
    expect(
      restoreFortiNaoPodeConfirmar(
        new DomainError(500, "cml_write_inconsistente_bloqueado"),
      ),
    ).toBe(true);
    expect(restoreFortiNaoPodeConfirmar(new Error("boom"))).toBe(false);
  });

  it("withF2FortiosWriteBinding: falha na fn ainda restaura RO", async () => {
    let phase: "ro" | "write" = "ro";
    const order: string[] = [];

    const tx = txQue((q, values) => {
      if (isDeviceLoad(q)) {
        return [
          deviceRow({
            credential_id: phase === "ro" ? RO_ID : WRITE_ID,
            credential_alias:
              phase === "ro" ? F2_FORTIOS_ALIAS_RO : F2_FORTIOS_ALIAS_WRITE,
          }),
        ];
      }
      if (q.includes("automation_inventory_binding")) {
        return [{ lab_class: F2_FORTIOS_LAB_CLASS, inventory_name: "lab-fortios-hw" }];
      }
      if (isCredByAlias(q)) {
        const alias = String(values[0]);
        if (alias === F2_FORTIOS_ALIAS_WRITE) {
          return [{ id: WRITE_ID, alias, status: "ativa" }];
        }
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (isCredById(q)) {
        return [{ id: RO_ID, alias: F2_FORTIOS_ALIAS_RO, status: "ativa" }];
      }
      if (q.includes("update device")) {
        const next = String(values[0]);
        phase = next === WRITE_ID ? "write" : "ro";
        order.push(`update:${phase}`);
        return [{ id: DEVICE_ID }];
      }
      if (isPostCheck(q)) {
        return [{ credential_id: RO_ID, alias: F2_FORTIOS_ALIAS_RO }];
      }
      return [];
    });

    await expect(
      withF2FortiosWriteBinding(tx, scope, "u1", "corr-4", DEVICE_ID, async () => {
        await Promise.resolve();
        order.push("fn");
        throw new Error("boom_launch");
      }),
    ).rejects.toThrow("boom_launch");
    expect(order).toEqual(["update:write", "fn", "update:ro"]);
    expect(phase).toBe("ro");
  });
});
