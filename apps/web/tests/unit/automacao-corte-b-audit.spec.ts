import { describe, it, expect } from "vitest";
import { ALLOWED_FIELDS } from "@/lib/audit/redact.js";
import { PILOT_VENDOR_CLASSES } from "@/lib/automacao/types.js";

/** T923/T924 · Campos de auditoria Corte B e tipos do piloto. */
describe("auditoria e tipos Corte B (W5)", () => {
  const eventos = [
    "automation.catalog.published",
    "automation.execution.denied",
    "automation.execution.started",
    "automation.execution.callback",
    "automation.execution.cancelled",
    "automation.execution.completed",
    "automation.execution.partial",
    "automation.rollback.started",
    "automation.rollback.completed",
    "automation.window.created",
    "automation.vendor_limit.updated",
    "automation.secret_access",
  ] as const;

  it("todo evento 0039 tem lista de permissão em redact", () => {
    for (const ev of eventos) {
      expect(ALLOWED_FIELDS[ev], ev).toBeDefined();
      expect(ALLOWED_FIELDS[ev]!.length).toBeGreaterThan(0);
    }
  });

  it("listas de auditoria não admitem campos de segredo", () => {
    const proibidos = /password|secret|token|credential_value|extra_vars/i;
    for (const ev of eventos) {
      for (const campo of ALLOWED_FIELDS[ev]!) {
        expect(campo).not.toMatch(proibidos);
      }
    }
  });

  it("piloto D-5-B-06+D-7 expõe combinações (inclui routeros/vlan e fortios/address_object)", () => {
    expect(PILOT_VENDOR_CLASSES).toEqual([
      { vendor: "cisco_ios_xe", command_class: "vlan" },
      { vendor: "fortios", command_class: "firewall_policy" },
      { vendor: "fortios", command_class: "address_object" },
      { vendor: "routeros", command_class: "vlan" },
    ]);
  });

  it("conflict_detected permite reason canônico (T1232 matching RouterOS)", () => {
    expect(ALLOWED_FIELDS["automation.plan.conflict_detected"]).toEqual([
      "plan_id",
      "severity",
      "conflict_count",
      "reason",
    ]);
  });
});
