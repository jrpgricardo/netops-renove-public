import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import {
  assertDeviceIsLab,
  listBindings,
  upsertBinding,
} from "../../lib/automacao/inventory-lab.js";
import { DomainError } from "../../lib/api/session.js";

/** T1031 · Bindings de inventário lab com tx mock. */
const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-1", environmentId: "env-1" };

function txQue(respostas: (q: string, values: unknown[]) => unknown): postgres.TransactionSql {
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    return Promise.resolve(respostas(q, values));
  }) as unknown as postgres.TransactionSql;
}

describe("inventory-lab (listBindings / upsertBinding / assertDeviceIsLab)", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("listBindings devolve items", async () => {
    const items = [
      {
        id: "b1",
        device_id: "d1",
        lab_class: "simulador_iosxe_vlan" as const,
        inventory_name: "lab-iosxe",
        active: true,
        created_by: "u1",
        created_at: new Date(),
        updated_at: new Date(),
      },
    ];
    const tx = txQue(() => items);
    await expect(listBindings(tx)).resolves.toEqual({ items });
  });

  it("upsertBinding persiste e audita binding_updated", async () => {
    const row = {
      id: "b1",
      device_id: "d1",
      lab_class: "simulador_fortios_policy" as const,
      inventory_name: "lab-fortios",
      active: true,
      created_by: "u1",
      created_at: new Date(),
      updated_at: new Date(),
    };
    const tx = txQue(() => [row]);
    const r = await upsertBinding(
      tx,
      scope,
      "u1",
      {
        device_id: "d1",
        lab_class: "simulador_fortios_policy",
        inventory_name: "lab-fortios",
        active: true,
      },
      "corr-1",
    );
    expect(r).toEqual(row);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.inventory.binding_updated",
        outcome: "sucesso",
        params: expect.objectContaining({
          device_id: "d1",
          lab_class: "simulador_fortios_policy",
          active: true,
        }) as Record<string, unknown>,
      }),
    );
  });

  it("upsertBinding aceita lab_routeros_vlan", async () => {
    const row = {
      id: "b-ros",
      device_id: "d-ros",
      lab_class: "lab_routeros_vlan" as const,
      inventory_name: "lab-routeros-logical",
      active: true,
      created_by: "u1",
      created_at: new Date(),
      updated_at: new Date(),
    };
    const tx = txQue(() => [row]);
    await expect(
      upsertBinding(
        tx,
        scope,
        "u1",
        {
          device_id: "d-ros",
          lab_class: "lab_routeros_vlan",
          inventory_name: "lab-routeros-logical",
        },
        "corr-ros",
      ),
    ).resolves.toMatchObject({ lab_class: "lab_routeros_vlan", inventory_name: "lab-routeros-logical" });
  });

  it("upsertBinding rejeita lab_class fora do piloto", async () => {
    const tx = txQue(() => []);
    await expect(
      upsertBinding(
        tx,
        scope,
        "u1",
        {
          device_id: "d1",
          lab_class: "producao_real",
          inventory_name: "x",
        },
        "corr-2",
      ),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      upsertBinding(
        tx,
        scope,
        "u1",
        {
          device_id: "d1",
          lab_class: "producao_real",
          inventory_name: "x",
        },
        "corr-2",
      ),
    ).rejects.toMatchObject({ status: 422, code: "fora_do_piloto" });
  });

  it("upsertBinding recusa device fora do escopo sem inserir", async () => {
    audit.mockClear();
    const tx = txQue((q) => {
      if (q.includes("insert into automation_inventory_binding")) {
        throw new Error("insert não deve ocorrer");
      }
      return [];
    });
    await expect(
      upsertBinding(
        tx,
        scope,
        "u1",
        {
          device_id: "d-alheio",
          lab_class: "simulador_fortios_policy",
          inventory_name: "lab-fortios",
        },
        "corr-alheio",
      ),
    ).rejects.toMatchObject({ status: 404, code: "dispositivo_nao_encontrado" });
    expect(audit).not.toHaveBeenCalled();
  });

  it("assertDeviceIsLab ok com binding ativo", async () => {
    const tx = txQue(() => [{ lab_class: "simulador_iosxe_vlan" }]);
    await expect(assertDeviceIsLab(tx, "d1")).resolves.toEqual({
      ok: true,
      lab_class: "simulador_iosxe_vlan",
    });
  });

  it("assertDeviceIsLab → alvo_nao_laboratorio sem binding", async () => {
    const tx = txQue(() => []);
    await expect(assertDeviceIsLab(tx, "d-missing")).resolves.toEqual({
      ok: false,
      codigo: "alvo_nao_laboratorio",
    });
  });

  it("assertDeviceIsLab → binding_lab_ambiguo com duas classes", async () => {
    const tx = txQue(() => [
      { lab_class: "lab_cml_iosxe_vlan", inventory_name: "cml-lab" },
      { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
    ]);
    await expect(assertDeviceIsLab(tx, "d1")).resolves.toEqual({
      ok: false,
      codigo: "binding_lab_ambiguo",
    });
  });
});
