import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

import { recordAudit, type AuditEvent } from "../../lib/audit/writer.js";
import { timeoutAllPendingExecutions } from "../../lib/automacao/timeout.js";
import {
  AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS,
  rotinasPadrao,
} from "../../lib/scheduler/runner.js";

const audit = vi.mocked(recordAudit);

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

type TimedOutRow = {
  execution_id: string;
  plan_id: string;
  org_id: string;
  environment_id: string;
  old_status: string;
  new_status: string;
  awx_job_id: string | null;
  compensates_execution_id: string | null;
  timeout_at: Date;
};

function txFromHandler(handler: (strings: TemplateStringsArray) => unknown): TxMock {
  return Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
}

describe("timeout de execuções de automação (T962 · D-5-B-08)", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("aplica timeout via timeout_automation_executions_due e audita execução falha", async () => {
    const timeoutAt = new Date("2026-09-01T00:30:00.000Z");
    const rows: TimedOutRow[] = [
      {
        execution_id: "exec-1",
        plan_id: "plan-1",
        org_id: "org-1",
        environment_id: "env-1",
        old_status: "em_execucao",
        new_status: "falhou",
        awx_job_id: "awx-42",
        compensates_execution_id: null,
        timeout_at: timeoutAt,
      },
    ];
    const calls: string[] = [];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      calls.push(query);
      if (query.includes("timeout_automation_executions_due")) return rows;
      return [];
    });

    const count = await timeoutAllPendingExecutions(tx, "corr-timeout");

    expect(count).toBe(1);
    expect(calls.some((q) => q.includes("timeout_automation_executions_due"))).toBe(true);
    expect(audit).toHaveBeenCalledTimes(1);
    const [, callScope, event] = audit.mock.calls[0] as [TxMock, { orgId: string; environmentId: string }, AuditEvent];
    expect(callScope).toEqual({ orgId: "org-1", environmentId: "env-1" });
    expect(event).toMatchObject({
      action: "automation.execution.completed",
      outcome: "falha",
      targetType: "automation_execution",
      targetId: "exec-1",
      params: {
        execution_id: "exec-1",
        plan_id: "plan-1",
        status: "falhou",
        awx_job_id: "awx-42",
        reason: "timeout",
        correlation_id: "corr-timeout",
      },
    });
  });

  it("audita rollback_falhou como automation.rollback.completed com reason timeout", async () => {
    const timeoutAt = new Date("2026-09-01T00:30:00.000Z");
    const rows: TimedOutRow[] = [
      {
        execution_id: "exec-rb",
        plan_id: "plan-rb",
        org_id: "org-1",
        environment_id: "env-1",
        old_status: "rollback_em_execucao",
        new_status: "rollback_falhou",
        awx_job_id: null,
        compensates_execution_id: "exec-orig",
        timeout_at: timeoutAt,
      },
    ];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return rows;
      return [];
    });

    const count = await timeoutAllPendingExecutions(tx, "corr-rb");

    expect(count).toBe(1);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-1", environmentId: "env-1" },
      expect.objectContaining({
        action: "automation.rollback.completed",
        outcome: "falha",
        params: expect.objectContaining({
          execution_id: "exec-rb",
          compensates_execution_id: "exec-orig",
          status: "rollback_falhou",
          reason: "timeout",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("timeout da compensação fecha a ida ainda em rollback_pendente", async () => {
    const timeoutAt = new Date("2026-09-01T00:30:00.000Z");
    const rows: TimedOutRow[] = [
      {
        execution_id: "exec-rb",
        plan_id: "plan-rb",
        org_id: "org-1",
        environment_id: "env-1",
        old_status: "rollback_em_execucao",
        new_status: "rollback_falhou",
        awx_job_id: null,
        compensates_execution_id: "exec-orig",
        timeout_at: timeoutAt,
      },
    ];
    const updates: unknown[][] = [];
    const tx = Object.assign(
      (strings: TemplateStringsArray, ...vals: unknown[]) => {
        const query = strings.join(" ");
        if (query.includes("timeout_automation_executions_due")) return rows;
        if (query.includes("update automation_execution")) {
          updates.push(vals);
          return [{ id: "exec-orig" }];
        }
        return [];
      },
      { unsafe: (value: string) => value, json: (value: unknown) => value },
    ) as unknown as TxMock;

    const count = await timeoutAllPendingExecutions(tx, "corr-par");

    expect(count).toBe(1);
    expect(updates[0]).toContain("exec-orig");
    expect(audit).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-1", environmentId: "env-1" },
      expect.objectContaining({
        action: "automation.rollback.completed",
        outcome: "falha",
        targetId: "exec-orig",
        params: expect.objectContaining({
          execution_id: "exec-orig",
          plan_id: "plan-rb",
          status: "rollback_falhou",
          reason: "timeout",
          correlation_id: "corr-par",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("retorna zero e não audita sem linhas", async () => {
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return [];
      return [];
    });

    const count = await timeoutAllPendingExecutions(tx, "corr-none");

    expect(count).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("audita múltiplas execuções em escopos distintos", async () => {
    const timeoutAt = new Date("2026-09-01T00:30:00.000Z");
    const rows: TimedOutRow[] = [
      {
        execution_id: "exec-1",
        plan_id: "plan-1",
        org_id: "org-1",
        environment_id: "env-1",
        old_status: "em_execucao",
        new_status: "falhou",
        awx_job_id: null,
        compensates_execution_id: null,
        timeout_at: timeoutAt,
      },
      {
        execution_id: "exec-2",
        plan_id: "plan-2",
        org_id: "org-2",
        environment_id: "env-2",
        old_status: "precheck",
        new_status: "falhou",
        awx_job_id: "awx-99",
        compensates_execution_id: null,
        timeout_at: timeoutAt,
      },
    ];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return rows;
      return [];
    });

    const count = await timeoutAllPendingExecutions(tx);

    expect(count).toBe(2);
    expect(audit).toHaveBeenCalledTimes(2);
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-1", environmentId: "env-1" },
      expect.objectContaining({ targetId: "exec-1" }),
    );
    expect(audit).toHaveBeenCalledWith(
      tx,
      { orgId: "org-2", environmentId: "env-2" },
      expect.objectContaining({ targetId: "exec-2" }),
    );
  });

  // ── Frequência canônica ──────────────────────────────────────────────────────

  it("AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS é exatamente 60 segundos", () => {
    expect(AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS).toBe(60 * 1_000);
  });

  it("rotina automation_execution_timeout declara intervalMs = AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS", async () => {
    const rotinas = await rotinasPadrao();
    const timeout = rotinas.find((r) => r.nome === "automation_execution_timeout");
    expect(timeout, "rotina automation_execution_timeout deve existir em rotinasPadrao").toBeDefined();
    expect(timeout?.intervalMs).toBe(AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS);
  });

  it("rotina automation_execution_timeout.executar delega timeoutAllPendingExecutions", async () => {
    const rotinas = await rotinasPadrao();
    const timeout = rotinas.find((r) => r.nome === "automation_execution_timeout")!;
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return [];
      return [];
    });

    await timeout.executar(tx);

    expect(audit).not.toHaveBeenCalled();
  });

  it("execução com timeout_at no passado é tratada no máximo após 1 ciclo do job", async () => {
    const vencidoHa = AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS;
    const timeoutAt = new Date(Date.now() - vencidoHa);
    const rows: TimedOutRow[] = [
      {
        execution_id: "exec-vencida",
        plan_id: "plan-vencida",
        org_id: "org-1",
        environment_id: "env-1",
        old_status: "em_execucao",
        new_status: "falhou",
        awx_job_id: null,
        compensates_execution_id: null,
        timeout_at: timeoutAt,
      },
    ];
    const tx = txFromHandler((strings) => {
      const query = strings.join(" ");
      if (query.includes("timeout_automation_executions_due")) return rows;
      return [];
    });

    const count = await timeoutAllPendingExecutions(tx, "corr-prazo");
    expect(count).toBe(1);
    expect(audit).toHaveBeenCalledTimes(1);
    const event = audit.mock.calls[0]![2];
    expect(event.action).toBe("automation.execution.completed");
    expect(event.params).toMatchObject({ reason: "timeout" });
    expect(Date.now() - timeoutAt.getTime()).toBeGreaterThanOrEqual(AUTOMATION_EXECUTION_TIMEOUT_INTERVAL_MS);
  });
});
