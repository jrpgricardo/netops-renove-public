import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/devices/installation-allowlist.js", () => ({
  validarDestinoDeInstalacao: vi.fn(() => ({ ok: true, host: "192.0.2.10" })),
}));
// Incremento 6 (T1035): gate de alinhamento chama o cliente AWX por padrão —
// mock resolve sempre "template encontrado" para não depender de rede/env.
vi.mock("../../lib/automacao/awx-client.js", () => ({
  clienteAwx: { assertJobTemplateExists: vi.fn(async () => {}) },
}));

import { recordAudit } from "../../lib/audit/writer.js";
import {
  checkVendorWriteAllowed,
  listVendorLimits,
  setVendorLimits,
  validateVendorLimitItems,
} from "../../lib/automacao/vendor-limits.js";
import { runPrecheck, precheckToDomainError } from "../../lib/automacao/precheck.js";
import { DomainError } from "../../lib/api/session.js";

const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-1", environmentId: "env-1" };

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

function txFromHandler(
  handler: (strings: TemplateStringsArray, ...values: unknown[]) => unknown,
): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("limites piloto vendor/classe (T961)", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  describe("validateVendorLimitItems", () => {
    it("aceita as três combinações do piloto", () => {
      expect(() =>
        validateVendorLimitItems([
          { vendor: "cisco_ios_xe", command_class: "vlan", allowed: true },
          { vendor: "fortios", command_class: "firewall_policy", allowed: false },
          { vendor: "routeros", command_class: "vlan", allowed: true },
        ]),
      ).not.toThrow();
    });

    it("rejeita par fora do piloto com policy_conflict", () => {
      try {
        validateVendorLimitItems([
          { vendor: "juniper", command_class: "vlan", allowed: true },
        ]);
        expect.unreachable("deveria lançar");
      } catch (e) {
        expect(e).toMatchObject({ code: "policy_conflict" });
      }
    });

    it("rejeita duplicata vendor+classe", () => {
      try {
        validateVendorLimitItems([
          { vendor: "cisco_ios_xe", command_class: "vlan", allowed: true },
          { vendor: "cisco_ios_xe", command_class: "vlan", allowed: false },
        ]);
        expect.unreachable("deveria lançar");
      } catch (e) {
        expect(e).toMatchObject({ code: "requisicao_malformada" });
      }
    });
  });

  describe("listVendorLimits", () => {
    it("devolve itens ordenados", async () => {
      const rows = [
        { vendor: "cisco_ios_xe", command_class: "vlan", allowed: true },
        { vendor: "fortios", command_class: "firewall_policy", allowed: true },
      ];
      const tx = txFromHandler((strings) => {
        if (strings.join(" ").includes("automation_vendor_write_limit")) return rows;
        return [];
      });
      expect(await listVendorLimits(tx)).toEqual({ items: rows });
    });
  });

  describe("setVendorLimits", () => {
    it("substitui todas as linhas do par e audita cada item", async () => {
      const calls: string[] = [];
      const items = [
        { vendor: "cisco_ios_xe", command_class: "vlan", allowed: true },
        { vendor: "fortios", command_class: "firewall_policy", allowed: true },
        { vendor: "routeros", command_class: "vlan", allowed: true },
      ];
      const tx = txFromHandler((strings) => {
        const q = strings.join(" ");
        calls.push(q);
        if (q.includes("select vendor")) return items;
        return [];
      });

      const out = await setVendorLimits(tx, scope, "admin-1", items, "corr-lim");

      expect(calls.some((q) => q.includes("delete from automation_vendor_write_limit"))).toBe(true);
      expect(calls.filter((q) => q.includes("insert into automation_vendor_write_limit"))).toHaveLength(3);
      expect(out).toEqual({ items });
      expect(audit).toHaveBeenCalledTimes(3);
      expect(audit).toHaveBeenCalledWith(
        tx,
        scope,
        expect.objectContaining({
          action: "automation.vendor_limit.updated",
          params: expect.objectContaining({ vendor: "cisco_ios_xe", allowed: true }) as Record<string, unknown>,
        }),
      );
    });

    it("lista vazia apaga tudo — deny-by-default", async () => {
      const calls: string[] = [];
      const tx = txFromHandler((strings) => {
        calls.push(strings.join(" "));
        return [];
      });

      const out = await setVendorLimits(tx, scope, "admin-1", [], "corr-empty");

      expect(calls.some((q) => q.includes("delete from automation_vendor_write_limit"))).toBe(true);
      expect(calls.some((q) => q.includes("insert into"))).toBe(false);
      expect(out).toEqual({ items: [] });
      expect(audit).not.toHaveBeenCalled();
    });

    it("propaga DomainError de validação", async () => {
      const tx = txFromHandler(() => []);
      await expect(
        setVendorLimits(
          tx,
          scope,
          "admin-1",
          [{ vendor: "invalid", command_class: "vlan", allowed: true }],
          "c",
        ),
      ).rejects.toBeInstanceOf(DomainError);
    });
  });

  describe("checkVendorWriteAllowed", () => {
    it("negado por padrão sem linha", async () => {
      const tx = txFromHandler(() => []);
      expect(await checkVendorWriteAllowed(tx, scope, "cisco_ios_xe", "vlan")).toBe(false);
    });

    it("negado quando allowed=false", async () => {
      const tx = txFromHandler(() => [{ allowed: false }]);
      expect(await checkVendorWriteAllowed(tx, scope, "fortios", "firewall_policy")).toBe(false);
    });

    it("permitido quando allowed=true", async () => {
      const tx = txFromHandler(() => [{ allowed: true }]);
      expect(await checkVendorWriteAllowed(tx, scope, "cisco_ios_xe", "vlan")).toBe(true);
    });

    it("normaliza mikrotik → routeros no par piloto", async () => {
      const tx = txFromHandler(() => [{ allowed: true }]);
      expect(await checkVendorWriteAllowed(tx, scope, "mikrotik", "vlan")).toBe(true);
      expect(await checkVendorWriteAllowed(tx, scope, "routeros", "vlan")).toBe(true);
    });

    it("negado para par fora do piloto sem consultar banco", async () => {
      let queried = false;
      const tx = txFromHandler(() => {
        queried = true;
        return [{ allowed: true }];
      });
      expect(await checkVendorWriteAllowed(tx, scope, "juniper", "vlan")).toBe(false);
      expect(queried).toBe(false);
    });
  });

  describe("precheck · limite_fornecedor", () => {
    function txPre(opts: {
      vendorLimit?: { allowed: boolean } | null;
      platformId?: string;
      commandClass?: string;
    } = {}): postgres.TransactionSql {
      return txFromHandler((strings) => {
        const q = strings.join(" ");
        if (q.includes("automation_playbook")) {
          return [{
            id: "pb-1",
            active: true,
            command_class: opts.commandClass ?? "vlan",
            // Incremento 6 (T1035): homologação/piloto exigidas por runPrecheck.
            homologation_status: "homologado",
            lab_only: true,
            content_hash: "a".repeat(64),
            awx_job_template_id: "jt-1",
          }];
        }
        if (q.includes("automation_plan_conflict") || q.includes("from device")) {
          return [{
            id: "d1",
            name: "rtr",
            management_address: "192.0.2.10",
            credential_id: "cred-1",
            platform_id: opts.platformId ?? "cisco_ios_xe",
            validation_state: "validated",
            archived_at: null,
          }];
        }
        if (q.includes("automation_device_backup_evidence")) {
          return [{ captured_at: new Date() }];
        }
        if (q.includes("automation_vendor_write_limit")) {
          if (opts.vendorLimit === null) return [];
          return [opts.vendorLimit ?? { allowed: true }];
        }
        // Incremento 6 (T1035) — alvo de laboratório + alinhamento de catálogo.
        if (q.includes("automation_inventory_binding")) {
          return [{ lab_class: "simulador_iosxe_vlan", presente: true }];
        }
        if (q.includes("automation_awx_instance")) {
          return [{ id: "awx-inst-1" }];
        }
        return [];
      });
    }

    it("falha com limite_fornecedor quando deny-by-default", async () => {
      const r = await runPrecheck(txPre({ vendorLimit: null }), scope, "p", "pb", "rtr");
      expect(r).toEqual({ ok: false, codigo: "limite_fornecedor" });
    });

    it("falha com limite_fornecedor quando allowed=false", async () => {
      const r = await runPrecheck(txPre({ vendorLimit: { allowed: false } }), scope, "p", "pb", "rtr");
      expect(r).toEqual({ ok: false, codigo: "limite_fornecedor" });
    });

    it("ok quando limite permitido", async () => {
      const r = await runPrecheck(txPre({ vendorLimit: { allowed: true } }), scope, "p", "pb", "rtr");
      expect(r).toMatchObject({
        ok: true,
        precheckResult: expect.objectContaining({ vendor_limit: "ok" }) as Record<string, unknown>,
      });
    });

    it("precheckToDomainError mapeia limite_fornecedor", () => {
      expect(precheckToDomainError("limite_fornecedor")).toMatchObject({
        status: 409,
        code: "limite_fornecedor",
      });
    });
  });
});
