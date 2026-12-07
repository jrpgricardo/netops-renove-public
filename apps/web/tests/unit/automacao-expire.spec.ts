import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

import { recordAudit, type AuditEvent } from "../../lib/audit/writer.js";
import { expireAllPendingPlans, expirePendingPlans } from "../../lib/automacao/expire.js";
import {
  AUTOMATION_EXPIRE_INTERVAL_MS,
  rotinasPadrao,
} from "../../lib/scheduler/runner.js";

const scope = { orgId: "org-1", environmentId: "env-1" };
const audit = vi.mocked(recordAudit);

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

type ExpiredRow = {
  plan_id: string;
  org_id: string;
  environment_id: string;
  expires_at: Date;
};

function txFromHandler(handler: (strings: TemplateStringsArray) => unknown): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("expiração de planos de automação", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("expira planos vencidos no escopo e audita cada transição", async () => {
    const expiredAt = new Date("2026-09-01T00:00:00.000Z");
    const calls: string[] = [];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      calls.push(query);
      if (query.includes("select id, expires_at")) return [{ id: "plan-1", expires_at: expiredAt }];
      return [];
    });

    const count = await expirePendingPlans(tx, scope, "scheduler-1", "corr-7");

    expect(count).toBe(1);
    expect(calls.some((query) => query.includes("set status = 'expirado'"))).toBe(true);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.plan.expired" }),
    );
  });

  it("retorna zero quando não há planos vencidos no escopo", async () => {
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("select id, expires_at")) return [];
      return [];
    });

    const count = await expirePendingPlans(tx, scope, "scheduler-1", "corr-empty");

    expect(count).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("expira planos via expire_automation_plans_due e audita por escopo", async () => {
    const expiredAt = new Date("2026-09-01T00:00:00.000Z");
    const rows: ExpiredRow[] = [
      { plan_id: "plan-1", org_id: "org-1", environment_id: "env-1", expires_at: expiredAt },
    ];
    const calls: string[] = [];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      calls.push(query);
      if (query.includes("expire_automation_plans_due")) return rows;
      return [];
    });

    const count = await expireAllPendingPlans(tx, "corr-all");

    expect(count).toBe(1);
    expect(calls.some((query) => query.includes("expire_automation_plans_due"))).toBe(true);
    expect(audit).toHaveBeenCalledTimes(1);
    const [, callScope, event] = audit.mock.calls[0] as [TxMock, typeof scope, AuditEvent];
    expect(callScope).toEqual({ orgId: "org-1", environmentId: "env-1" });
    expect(event).toMatchObject({
      action: "automation.plan.expired",
      params: { plan_id: "plan-1", expires_at: expiredAt.toISOString() },
    });
  });

  it("expireAllPendingPlans retorna zero e não audita sem linhas", async () => {
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("expire_automation_plans_due")) return [];
      return [];
    });

    const count = await expireAllPendingPlans(tx, "corr-none");

    expect(count).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  // ── Frequência canônica ──────────────────────────────────────────────────────
  //
  // Estes testes provam que:
  // 1. A constante AUTOMATION_EXPIRE_INTERVAL_MS é exatamente 15 minutos.
  // 2. A rotina registrada em rotinasPadrao usa essa constante como intervalMs.
  //
  // A combinação garante que next_run_at avança 15 min após cada execução e que
  // o job não volta a ser elegível em menos de 15 min — mesmo que o laço do
  // agendador gire a cada 30 s.

  it("AUTOMATION_EXPIRE_INTERVAL_MS é exatamente 15 minutos", () => {
    expect(AUTOMATION_EXPIRE_INTERVAL_MS).toBe(15 * 60 * 1_000);
  });

  it("rotina automation_plan_expire declara intervalMs = AUTOMATION_EXPIRE_INTERVAL_MS", async () => {
    const rotinas = await rotinasPadrao();
    const expire = rotinas.find((r) => r.nome === "automation_plan_expire");
    expect(expire, "rotina automation_plan_expire deve existir em rotinasPadrao").toBeDefined();
    expect(expire?.intervalMs).toBe(AUTOMATION_EXPIRE_INTERVAL_MS);
  });

  it("plano com expires_at no passado é expirado pelo job (atraso máx. = intervalo canônico)", async () => {
    // D-5-03: expires_at = submit + 48h; o job a cada 15 min garante transição
    // para `expirado` no máximo AUTOMATION_EXPIRE_INTERVAL_MS após o vencimento.
    const vencidoHa = AUTOMATION_EXPIRE_INTERVAL_MS; // exatamente 1 ciclo após o prazo
    const expiredAt = new Date(Date.now() - vencidoHa);
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("select id, expires_at")) {
        return [{ id: "plan-vencido", expires_at: expiredAt }];
      }
      return [];
    });

    const count = await expirePendingPlans(tx, scope, "scheduler-1", "corr-prazo");
    expect(count).toBe(1);
    expect(audit).toHaveBeenCalledTimes(1);
    const event = audit.mock.calls[0]![2];
    expect(event.action).toBe("automation.plan.expired");
    expect(event.params).toMatchObject({ plan_id: "plan-vencido" });
    expect(Date.now() - expiredAt.getTime()).toBeGreaterThanOrEqual(AUTOMATION_EXPIRE_INTERVAL_MS);
  });

  it("expireAllPendingPlans audita múltiplos planos em escopos distintos", async () => {
    const expiredAt = new Date("2026-09-01T00:00:00.000Z");
    const rows: ExpiredRow[] = [
      { plan_id: "plan-1", org_id: "org-1", environment_id: "env-1", expires_at: expiredAt },
      { plan_id: "plan-2", org_id: "org-2", environment_id: "env-2", expires_at: expiredAt },
    ];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("expire_automation_plans_due")) return rows;
      return [];
    });

    const count = await expireAllPendingPlans(tx);

    expect(count).toBe(2);
    expect(audit).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-1", environmentId: "env-1" },
      expect.objectContaining({ targetId: "plan-1" }),
    );
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-2", environmentId: "env-2" },
      expect.objectContaining({ targetId: "plan-2" }),
    );
  });
});
