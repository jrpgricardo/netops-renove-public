import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/devices/installation-allowlist.js", () => ({
  validarDestinoDeInstalacao: vi.fn(() => ({ ok: true, host: "192.0.2.10" })),
}));
vi.mock("../../lib/automacao/alignment.js", () => ({
  checkPlaybookAlignment: vi.fn(),
}));

import { validarDestinoDeInstalacao } from "../../lib/devices/installation-allowlist.js";
import { checkPlaybookAlignment } from "../../lib/automacao/alignment.js";
import {
  precheckToDomainError,
  resolverAlvoDispositivo,
  runPrecheck,
} from "../../lib/automacao/precheck.js";

/**
 * T1035 · Pré-check lab: alvo_nao_laboratorio / awx_drift / fora_do_piloto
 * antes do cliente AWX. Tx mock; alignment injetável.
 */
const allow = vi.mocked(validarDestinoDeInstalacao);
const align = vi.mocked(checkPlaybookAlignment);
const scope = { orgId: "org-1", environmentId: "env-1" };

const playbookLab = {
  id: "pb-1",
  active: true,
  command_class: "vlan",
  homologation_status: "homologado",
  lab_only: true,
  content_hash: "a".repeat(64),
};

const deviceOk = {
  id: "d1",
  name: "rtr",
  management_address: "192.0.2.10",
  credential_id: "cred-1",
  platform_id: "cisco_ios_xe",
  validation_state: "validated",
  archived_at: null,
};

function txLab(opts: {
  playbook?: typeof playbookLab | null | Record<string, unknown>;
  device?: typeof deviceOk | null;
  backup?: boolean;
  vendorLimit?: { allowed: boolean } | null;
  labBinding?: { lab_class: string } | null;
}): postgres.TransactionSql {
  return ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("automation_playbook")) {
      return Promise.resolve(
        opts.playbook === null ? [] : [opts.playbook ?? playbookLab],
      );
    }
    if (q.includes("automation_plan_conflict") || q.includes("from device")) {
      return Promise.resolve(opts.device === null ? [] : [opts.device ?? deviceOk]);
    }
    if (q.includes("automation_device_backup_evidence")) {
      return Promise.resolve(opts.backup === false ? [] : [{ captured_at: new Date() }]);
    }
    if (q.includes("automation_vendor_write_limit")) {
      if (opts.vendorLimit === null) return Promise.resolve([]);
      return Promise.resolve([opts.vendorLimit ?? { allowed: true }]);
    }
    if (q.includes("automation_inventory_binding")) {
      return Promise.resolve(
        opts.labBinding === null ? [] : [opts.labBinding ?? { lab_class: "simulador_iosxe_vlan" }],
      );
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
}

describe("resolverAlvoDispositivo", () => {
  it("recusa quando nome ou endereço casa com mais de um device ativo", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_plan_conflict")) return Promise.resolve([]);
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d1" }, { id: "d2" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverAlvoDispositivo(tx, "plan-1", "rtr")).resolves.toEqual({
      status: "ambiguo",
    });
  });

  it("devolve o único device pelo mesmo predicado do gate", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_plan_conflict")) return Promise.resolve([]);
      if (q.includes("or management_address")) return Promise.resolve([{ id: "d1" }]);
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverAlvoDispositivo(tx, "plan-1", "192.0.2.10")).resolves.toEqual({
      status: "unico",
      id: "d1",
    });
  });
});

describe("runPrecheck (Incremento 6 / lab)", () => {
  beforeEach(() => {
    allow.mockReset();
    allow.mockReturnValue({ ok: true, host: "192.0.2.10" });
    align.mockReset();
    align.mockResolvedValue({
      playbook_id: "pb-1",
      result: "alinhado",
      template_found: true,
      hash_matches: true,
      inventory_lab_only: true,
      content_hash: playbookLab.content_hash,
      checked_at: new Date(),
    });
  });

  it("alvo_nao_laboratorio sem binding ativo", async () => {
    const r = await runPrecheck(txLab({ labBinding: null }), scope, "p", "pb-1", "rtr");
    expect(r).toEqual({ ok: false, codigo: "alvo_nao_laboratorio" });
    expect(align).not.toHaveBeenCalled();
  });

  it("lab_only=false permite alvo real sem binding de laboratório", async () => {
    // Aceitação PRD: CHECK lab_only removido; assertDeviceIsLab só quando lab_only.
    const r = await runPrecheck(
      txLab({ playbook: { ...playbookLab, lab_only: false }, labBinding: null }),
      scope,
      "p",
      "pb-1",
      "rtr",
    );
    expect(r).toMatchObject({ ok: true, deviceId: "d1", playbookId: "pb-1" });
    if (r.ok) {
      expect(r.precheckResult.lab_class).toBeNull();
    }
  });

  it("awx_drift propaga do gate de alinhamento", async () => {
    align.mockResolvedValue({
      playbook_id: "pb-1",
      result: "awx_drift",
      template_found: false,
      hash_matches: true,
      inventory_lab_only: true,
      content_hash: playbookLab.content_hash,
      checked_at: new Date(),
    });
    const r = await runPrecheck(txLab({}), scope, "p", "pb-1", "rtr", {
      actorId: "u1",
      correlationId: "corr-1",
    });
    expect(r).toEqual({ ok: false, codigo: "awx_drift" });
  });

  it("motor_indisponivel propaga do gate de alinhamento", async () => {
    align.mockResolvedValue({
      playbook_id: "pb-1",
      result: "motor_indisponivel",
      template_found: false,
      hash_matches: false,
      inventory_lab_only: true,
      content_hash: null,
      checked_at: new Date(),
    });
    const r = await runPrecheck(txLab({}), scope, "p", "pb-1", "rtr");
    expect(r).toEqual({ ok: false, codigo: "motor_indisponivel" });
  });

  it("ok com lab + alinhamento (antes do cliente AWX)", async () => {
    const r = await runPrecheck(txLab({}), scope, "p", "pb-1", "rtr", {
      actorId: "gestor-1",
      correlationId: "corr-ok",
    });
    expect(r).toMatchObject({
      ok: true,
      deviceId: "d1",
      credentialId: "cred-1",
      precheckResult: expect.objectContaining({
        lab_class: "simulador_iosxe_vlan",
        alignment: "alinhado",
      }) as Record<string, unknown>,
    });
    expect(align).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      "pb-1",
      "gestor-1",
      "corr-ok",
      undefined,
    );
  });

  it("RouterOS: live skip até SC-134; fail-closed quando autorizado sem runner", async () => {
    const pbRos = { ...playbookLab, slug: "lab-routeros-vlan" };
    const deviceRos = { ...deviceOk, platform_id: "routeros" };
    const txRos = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_playbook")) return Promise.resolve([pbRos]);
      if (q.includes("automation_plan_conflict") || q.includes("from device")) {
        return Promise.resolve([deviceRos]);
      }
      if (q.includes("plan_structured")) {
        return Promise.resolve([
          {
            plan_structured: {
              parameters: {
                bridge: "bridge",
                vlan_id: 3001,
                state: "present",
                name: "lab-3001",
                tagged: ["ether2"],
                untagged: [],
              },
            },
          },
        ]);
      }
      if (q.includes("automation_device_backup_evidence")) {
        return Promise.resolve([{ captured_at: new Date() }]);
      }
      if (q.includes("automation_vendor_write_limit")) {
        return Promise.resolve([{ allowed: true }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    const skipped = await runPrecheck(txRos, scope, "p", "pb-1", "rtr", {
      env: {},
      liveSession: { sc134_write_authorized: false },
    });
    expect(skipped).toMatchObject({
      ok: true,
      precheckResult: expect.objectContaining({
        live_precheck: "skipped_until_sc134",
      }) as Record<string, unknown>,
    });

    const semRunner = await runPrecheck(txRos, scope, "p", "pb-1", "rtr", {
      env: { NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK: "1" },
      liveSession: { sc134_write_authorized: true },
    });
    expect(semRunner).toEqual({ ok: false, codigo: "routeros_acesso_admin_falhou" });

    const liveOk = await runPrecheck(txRos, scope, "p", "pb-1", "rtr", {
      env: { NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK: "1" },
      liveSession: { sc134_write_authorized: true },
      livePrecheck: () =>
        Promise.resolve({
          ok: true as const,
          phase: "pre" as const,
          summary: { bridge: "bridge", vlan_id: 3001, bridge_present: true },
        }),
    });
    expect(liveOk).toMatchObject({
      ok: true,
      precheckResult: expect.objectContaining({ live_precheck: "ok" }) as Record<
        string,
        unknown
      >,
    });

    const identidadeNegada = await runPrecheck(txRos, scope, "p", "pb-1", "rtr", {
      env: { NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK: "1" },
      liveSession: { sc134_write_authorized: true },
      livePrecheck: () =>
        Promise.resolve({
          ok: true as const,
          phase: "pre" as const,
          summary: {
            bridge: "bridge",
            vlan_id: 3001,
            host_identity_ok: false,
          },
        }),
    });
    expect(identidadeNegada).toEqual({
      ok: false,
      codigo: "routeros_host_identity_divergente",
    });

    const liveFail = await runPrecheck(txRos, scope, "p", "pb-1", "rtr", {
      env: { NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK: "1" },
      liveSession: { sc134_write_authorized: true },
      livePrecheck: () =>
        Promise.resolve({ ok: false as const, codigo: "routeros_vlan_conflito" }),
    });
    expect(liveFail).toEqual({ ok: false, codigo: "routeros_vlan_conflito" });
  });

  it("precheckToDomainError mapeia códigos lab", () => {
    expect(precheckToDomainError("alvo_nao_laboratorio")).toMatchObject({
      status: 409,
      code: "alvo_nao_laboratorio",
    });
    expect(precheckToDomainError("awx_drift")).toMatchObject({ status: 409 });
    expect(precheckToDomainError("motor_indisponivel")).toMatchObject({ status: 409 });
    expect(precheckToDomainError("fora_do_piloto")).toMatchObject({
      status: 422,
      code: "fora_do_piloto",
    });
    expect(precheckToDomainError("parametro_invalido_lab_fortios_address")).toMatchObject({
      status: 422,
      code: "parametro_invalido_lab_fortios_address",
    });
    expect(precheckToDomainError("f2_fortios_operacao_nao_permitida")).toMatchObject({
      status: 422,
      code: "f2_fortios_operacao_nao_permitida",
    });
    // H-F2-L1: explícito no mapa (paridade CML credencial_write_ausente → 409).
    expect(precheckToDomainError("f2_fortios_write_ausente")).toMatchObject({
      status: 409,
      code: "f2_fortios_write_ausente",
    });
    expect(precheckToDomainError("credencial_write_ausente")).toMatchObject({
      status: 409,
      code: "credencial_write_ausente",
    });
  });
});

describe("runPrecheck F2 Forti address_object", () => {
  beforeEach(() => {
    allow.mockReset();
    allow.mockReturnValue({ ok: true, host: "192.0.2.10" });
    align.mockReset();
    align.mockResolvedValue({
      playbook_id: "pb-1",
      result: "alinhado",
      template_found: true,
      hash_matches: true,
      inventory_lab_only: true,
      content_hash: "a".repeat(64),
      checked_at: new Date(),
    });
  });

  function txForti(opts: {
    params?: Record<string, unknown>;
    slug?: string;
    command_class?: string;
    credentialAlias?: string;
  }): postgres.TransactionSql {
    const params = opts.params ?? {
      name: "netops-lab-addr1",
      state: "present",
      subnet: "203.0.113.10/32",
    };
    const credentialAlias = opts.credentialAlias ?? "fortigate-lab-ro";
    return ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_playbook")) {
        return Promise.resolve([{
          id: "pb-ftg",
          active: true,
          command_class: opts.command_class ?? "address_object",
          slug: opts.slug ?? "lab-fortios-address-object",
          homologation_status: "homologado",
          lab_only: true,
          content_hash: "a".repeat(64),
        }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && !q.includes("backup"))) {
        return Promise.resolve([{
          id: "d-ftg",
          name: "fortigate-lab",
          management_address: "192.0.2.10",
          credential_id: "cred-ftg",
          platform_id: "fortios",
          validation_state: "validated",
          archived_at: null,
          tags: [],
        }]);
      }
      if (q.includes("from automation_plan where") || q.includes("select plan_structured")) {
        return Promise.resolve([{ plan_structured: { parameters: params } }]);
      }
      if (q.includes("from credential") && q.includes("alias")) {
        return Promise.resolve([{ alias: credentialAlias }]);
      }
      if (q.includes("automation_device_backup_evidence")) {
        return Promise.resolve([{ captured_at: new Date() }]);
      }
      if (q.includes("automation_vendor_write_limit")) {
        return Promise.resolve([{ allowed: true }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_fortios_address_object" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
  }

  it("aceita parâmetros address_object válidos", async () => {
    const r = await runPrecheck(txForti({}), scope, "p", "pb-ftg", "fortigate-lab");
    expect(r.ok).toBe(true);
  });

  it("HW exige fortigate-lab-write no device", async () => {
    const r = await runPrecheck(
      txForti({
        slug: "lab-fortios-address-object-hw",
        credentialAlias: "fortigate-lab-ro",
      }),
      scope,
      "p",
      "pb-ftg",
      "fortigate-lab",
    );
    expect(r).toEqual({ ok: false, codigo: "f2_fortios_write_ausente" });
  });

  it("HW aceita quando device tem fortigate-lab-write", async () => {
    const r = await runPrecheck(
      txForti({
        slug: "lab-fortios-address-object-hw",
        credentialAlias: "fortigate-lab-write",
      }),
      scope,
      "p",
      "pb-ftg",
      "fortigate-lab",
    );
    expect(r.ok).toBe(true);
  });

  it("recusa nome sem prefixo netops-lab-", async () => {
    const r = await runPrecheck(
      txForti({ params: { name: "bad-name", state: "present", subnet: "203.0.113.10/32" } }),
      scope,
      "p",
      "pb-ftg",
      "fortigate-lab",
    );
    expect(r).toEqual({ ok: false, codigo: "parametro_invalido_lab_fortios_address" });
  });

  it("recusa policyid no plano", async () => {
    const r = await runPrecheck(
      txForti({
        params: {
          name: "netops-lab-addr1",
          state: "present",
          subnet: "203.0.113.10/32",
          policyid: 1,
        },
      }),
      scope,
      "p",
      "pb-ftg",
      "fortigate-lab",
    );
    expect(r).toEqual({ ok: false, codigo: "f2_fortios_operacao_nao_permitida" });
  });
});
