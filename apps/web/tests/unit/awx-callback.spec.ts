import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

import { recordAudit } from "../../lib/audit/writer.js";
import { aplicarCallbackAwx } from "../../lib/automacao/executions.js";
import { DomainError } from "../../lib/api/session.js";

const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-claim", environmentId: "env-claim" };

function comSavepoint(fn: postgres.TransactionSql): postgres.TransactionSql {
  Object.assign(fn, {
    json: (v: unknown) => v,
    savepoint: (a: unknown, b?: unknown) => {
      const cb = typeof a === "function" ? a : b;
      return (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
    },
  });
  return fn;
}

/** T932 · Callback ignora org_id do corpo; parcial ≠ sucesso. */
describe("aplicarCallbackAwx (W6)", () => {
  let updates: string[];
  let statusAtual: string;

  beforeEach(() => {
    audit.mockReset();
    updates = [];
    statusAtual = "em_execucao";
  });

  function makeTx(): postgres.TransactionSql {
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: statusAtual,
          awx_job_id: "job-1",
          correlation_id: "corr-1",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        const status = String(vals[0]);
        updates.push(`exec:${status}`);
        statusAtual = status;
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (sql.includes("update automation_plan")) {
        updates.push(`plan:${String(vals[0])}`);
        return Promise.resolve([{ id: "plan-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    return fn;
  }

  it("ignora org_id do corpo e audita com escopo da claim", async () => {
    await aplicarCallbackAwx(makeTx(), scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "sucesso",
      org_id: "org-atacante-ignorado",
    });
    const evento = audit.mock.calls[0]![2];
    const serial = JSON.stringify(evento);
    expect(serial).not.toContain("org-atacante-ignorado");
    expect(evento.params).toMatchObject({
      execution_id: "exec-1",
      status: "sucesso",
      awx_job_id: "job-1",
    });
    expect(updates).toContain("plan:executado");
  });

  it("replay do mesmo terminal não regrava o plano", async () => {
    statusAtual = "falhou";
    await aplicarCallbackAwx(makeTx(), scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "falhou",
    });
    expect(updates.some((u) => u.startsWith("plan:"))).toBe(false);
    expect(updates.some((u) => u.startsWith("exec:"))).toBe(false);
    expect(audit).toHaveBeenCalled();
  });

  it("replay de sucesso_parcial não apaga partial_targets nem reabre finished_at", async () => {
    const execUpdates: unknown[][] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: "sucesso_parcial",
          awx_job_id: "job-1",
          correlation_id: "corr-1",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        execUpdates.push(vals);
        return Promise.resolve([{ id: "exec-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);

    await aplicarCallbackAwx(fn, scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "sucesso_parcial",
    });

    expect(execUpdates).toEqual([]);
    expect(audit).toHaveBeenCalled();
  });

  it("plano já terminal com outro valor → 409, sem auditoria e sem execução confirmada", async () => {
    let execGravada = false;
    let usouSavepoint = false;
    const fn = ((strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-2",
          plan_id: "plan-1",
          status: "em_execucao",
          awx_job_id: "job-2",
          correlation_id: "corr-1",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        execGravada = true;
        return Promise.resolve([{ id: "exec-2" }]);
      }
      if (sql.includes("update automation_plan")) return Promise.resolve([]);
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, {
      json: (v: unknown) => v,
      savepoint: async (a: unknown, b?: unknown) => {
        usouSavepoint = true;
        const cb = typeof a === "function" ? a : b;
        try {
          return await (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
        } catch (erro) {
          execGravada = false;
          throw erro;
        }
      },
    });
    await expect(
      aplicarCallbackAwx(fn, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-2",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(usouSavepoint).toBe(true);
    expect(execGravada).toBe(false);
    expect(audit).not.toHaveBeenCalled();
  });

  it("sucesso_parcial não vira sucesso e usa ação partial", async () => {
    await aplicarCallbackAwx(makeTx(), scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "sucesso_parcial",
      partial_targets: { ok: ["a"], fail: ["b"] },
    });
    expect(audit.mock.calls[0]![2].action).toBe("automation.execution.partial");
    expect(updates).toContain("plan:executado_parcial");
  });

  it("compensação não regride para rollback_pendente nem repete rollback_em_execucao", async () => {
    for (const status of ["rollback_pendente", "rollback_em_execucao"] as const) {
      updates = [];
      audit.mockReset();
      const fn = ((strings: TemplateStringsArray) => {
        const sql = strings.join("?");
        if (sql.includes("from automation_execution")) {
          return Promise.resolve([{
            id: "exec-rb",
            plan_id: "plan-1",
            status: "rollback_em_execucao",
            awx_job_id: "job-rb",
            correlation_id: "corr-1",
            compensates_execution_id: "exec-orig",
          }]);
        }
        if (sql.includes("update automation_execution")) {
          updates.push("exec");
          return Promise.resolve([{ id: "exec-rb" }]);
        }
        return Promise.resolve([]);
      }) as unknown as postgres.TransactionSql;
      comSavepoint(fn);
      await expect(
        aplicarCallbackAwx(fn, scope, {
          execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          awx_job_id: "job-rb",
          status,
        }),
      ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
      expect(audit).not.toHaveBeenCalled();
      expect(updates).toEqual([]);
    }
  });

  it("ida em execução não aceita status intermediário de rollback", async () => {
    for (const status of ["rollback_pendente", "rollback_em_execucao"] as const) {
      updates = [];
      audit.mockReset();
      statusAtual = "em_execucao";
      await expect(
        aplicarCallbackAwx(makeTx(), scope, {
          execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          awx_job_id: "job-1",
          status,
        }),
      ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
      expect(audit).not.toHaveBeenCalled();
      expect(updates).toEqual([]);
    }
  });

  it("ida em rollback_pendente não avança para rollback_em_execucao", async () => {
    statusAtual = "rollback_pendente";
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "rollback_em_execucao",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("ida em execução não aceita rollback_concluido", async () => {
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "rollback_concluido",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("ida em rollback_pendente não se conclui sem a compensação", async () => {
    statusAtual = "rollback_pendente";
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "rollback_concluido",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("callback sucesso na execução original em rollback_pendente → 409", async () => {
    statusAtual = "rollback_pendente";
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("sucesso sem partial_targets não apaga fail já gravado", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: "pos_checagem",
          awx_job_id: "job-1",
          correlation_id: "corr-1",
          partial_targets: { fail: ["sw1"] },
        }]);
      }
      if (sql.includes("update automation_execution")) {
        updates.push("exec:sucesso");
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (sql.includes("update automation_plan")) {
        updates.push("plan:executado");
        return Promise.resolve([{ id: "plan-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);

    await expect(
      aplicarCallbackAwx(fn, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("callback não-terminal sem partial_targets não zera fail já gravado", async () => {
    const gravados: unknown[][] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: "pos_checagem",
          awx_job_id: "job-1",
          correlation_id: "corr-1",
          partial_targets: { fail: ["sw1"] },
        }]);
      }
      if (sql.includes("update automation_execution")) {
        gravados.push(vals);
        expect(sql).toContain("then partial_targets");
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (sql.includes("update automation_plan")) {
        return Promise.resolve([{ id: "plan-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);

    await aplicarCallbackAwx(fn, scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "em_execucao",
    });

    expect(gravados[0]?.[2]).toBe(true);
    expect(audit).toHaveBeenCalled();
  });

  it("callback sem partial_targets não apaga ok já gravado", async () => {
    const gravados: unknown[][] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: "em_execucao",
          awx_job_id: "job-1",
          correlation_id: "corr-1",
          partial_targets: { ok: ["sw1"] },
        }]);
      }
      if (sql.includes("update automation_execution")) {
        gravados.push(vals);
        expect(sql).toContain("then partial_targets");
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (sql.includes("update automation_plan")) {
        return Promise.resolve([{ id: "plan-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);

    await aplicarCallbackAwx(fn, scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-1",
      status: "em_execucao",
    });

    expect(gravados[0]?.[2]).toBe(true);
    expect(audit).toHaveBeenCalled();
  });

  it("sucesso com partial_targets.fail não promove o plano", async () => {
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
        partial_targets: { fail: ["sw1"] },
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(updates).not.toContain("plan:executado");
  });

  it("sucesso com partial_targets.fail que não é lista não promove o plano", async () => {
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
        partial_targets: { fail: "sw1" },
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(updates).not.toContain("plan:executado");
  });

  it("compensação com sucesso e partial_targets.fail não conclui o rollback", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-rb",
          plan_id: "plan-1",
          status: "rollback_em_execucao",
          awx_job_id: "job-rb",
          correlation_id: "corr-1",
          compensates_execution_id: "exec-orig",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        updates.push(`exec:${String(sql)}`);
        return Promise.resolve([{ id: "exec-rb" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    await expect(
      aplicarCallbackAwx(fn, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-rb",
        status: "sucesso",
        partial_targets: { fail: ["sw1"] },
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("compensação com fail que não é lista não conclui o rollback", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-rb",
          plan_id: "plan-1",
          status: "rollback_em_execucao",
          awx_job_id: "job-rb",
          correlation_id: "corr-1",
          compensates_execution_id: "exec-orig",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        updates.push("exec");
        return Promise.resolve([{ id: "exec-rb" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    await expect(
      aplicarCallbackAwx(fn, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-rb",
        status: "sucesso",
        partial_targets: { fail: "sw1" },
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("update que perde a corrida com o timeout não audita nem promove o plano", async () => {
    const vistos: string[] = [];
    const fn = ((strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      vistos.push(sql);
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-1",
          plan_id: "plan-1",
          status: "rollback_em_execucao",
          awx_job_id: "job-1",
          correlation_id: "corr-1",
          compensates_execution_id: "exec-orig",
        }]);
      }
      if (sql.includes("update automation_execution")) return Promise.resolve([]);
      if (sql.includes("update automation_plan")) {
        updates.push("plan");
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    await expect(
      aplicarCallbackAwx(fn, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
    expect(vistos.some((q) => q.includes("for update"))).toBe(true);
    expect(vistos.some((q) => q.includes("and status ="))).toBe(true);
    expect(audit).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("compensação sucesso_parcial vira rollback_falhou, não concluído", async () => {
    const gravados: string[] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-rb",
          plan_id: "plan-1",
          status: "rollback_em_execucao",
          awx_job_id: "job-rb",
          correlation_id: "corr-1",
          compensates_execution_id: "exec-orig",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        gravados.push(String(vals[0]));
        return Promise.resolve([{ id: "exec-rb" }]);
      }
      if (sql.includes("update automation_plan")) {
        gravados.push(`plano:${String(vals[0])}`);
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    await aplicarCallbackAwx(fn, scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-rb",
      status: "sucesso_parcial",
    });
    expect(gravados).toContain("rollback_falhou");
    expect(gravados).not.toContain("rollback_concluido");
    expect(gravados.some((g) => g.startsWith("plano:"))).toBe(false);
    expect(audit.mock.calls[0]?.[2]).toMatchObject({
      action: "automation.rollback.completed",
      outcome: "falha",
    });
  });

  it("compensação cancelado vira rollback_falhou e não mexe no plano", async () => {
    const gravados: string[] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_execution")) {
        return Promise.resolve([{
          id: "exec-rb",
          plan_id: "plan-1",
          status: "rollback_em_execucao",
          awx_job_id: "job-rb",
          correlation_id: "corr-1",
          compensates_execution_id: "exec-orig",
        }]);
      }
      if (sql.includes("update automation_execution")) {
        gravados.push(String(vals[0]));
        return Promise.resolve([{ id: "exec-rb" }]);
      }
      if (sql.includes("update automation_plan")) {
        gravados.push(`plano:${String(vals[0])}`);
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(fn);
    await aplicarCallbackAwx(fn, scope, {
      execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      awx_job_id: "job-rb",
      status: "cancelado",
    });
    expect(gravados).toContain("rollback_falhou");
    expect(gravados).not.toContain("cancelado");
    expect(gravados.some((g) => g.startsWith("plano:"))).toBe(false);
    expect(audit.mock.calls.at(-1)?.[2]).toMatchObject({
      action: "automation.rollback.completed",
      outcome: "falha",
    });
  });

  it("transição inválida a partir de terminal → 409", async () => {
    statusAtual = "sucesso";
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "falhou",
      }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("awx_job_id divergente → 409", async () => {
    await expect(
      aplicarCallbackAwx(makeTx(), scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-outro",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "invalid_state_transition", status: 409 });
  });

  it("execução inexistente → 404", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      if (strings.join("?").includes("from automation_execution")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    comSavepoint(tx);
    await expect(
      aplicarCallbackAwx(tx, scope, {
        execution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        awx_job_id: "job-1",
        status: "sucesso",
      }),
    ).rejects.toMatchObject({ code: "execucao_nao_encontrada", status: 404 });
  });
});
