import { describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import type { AutomationPlan } from "../../lib/planos/index.js";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

import { getPlan, listPlans, previewFromPlan } from "../../lib/planos/index.js";

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

const plan: AutomationPlan = {
  id: "plan-alias-1",
  status: "rascunho",
  intent_text: "verificar uplink",
  plan_structured: {
    target: "router-1",
    action: "Propor: verificar uplink",
    parameters: {},
    impact_summary: "Somente revisão humana",
    estimated_risk: "medium",
  },
  impact_summary: { target: "router-1", execution: "não executado" },
  conflict_count: 0,
  has_blocking_conflicts: false,
  created_by: "requester-1",
  approved_by: null,
  sod_policy: "strict",
  preview_hash: "hash-alias",
  expires_at: new Date("2099-01-01T00:00:00.000Z"),
  created_at: new Date("2026-09-01T00:00:00.000Z"),
  updated_at: new Date("2026-09-01T00:00:00.000Z"),
  conflicts: [],
};

function txFromHandler(handler: (strings: TemplateStringsArray) => unknown): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("alias lib/planos", () => {
  it("reexporta getPlan e listPlans da implementação em lib/automacao", async () => {
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("count(*)::int as total")) return [{ total: 1 }];
      if (query.includes("from automation_plan p")) return [plan];
      if (query.includes("select id, device_id")) return [];
      return [];
    });

    await expect(getPlan(tx, "plan-alias-1")).resolves.toMatchObject({ id: "plan-alias-1" });

    const listed = await listPlans(tx, null, 1);
    expect(listed.items).toHaveLength(1);
    expect(listed.total).toBe(1);
  });

  it("reexporta previewFromPlan com superfície estável", () => {
    const preview = previewFromPlan(plan);
    expect(preview).toMatchObject({
      plan_id: "plan-alias-1",
      preview_hash: "hash-alias",
      estimated_risk: "medium",
    });
  });
});
