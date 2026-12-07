import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { DomainError } from "../../lib/api/session.js";
import { AwxClientError } from "../../lib/automacao/awx-types.js";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import { aplicarCallbackAwx } from "../../lib/automacao/executions.js";
import {
  diagnosticoIntencao,
  lerIntencaoDaExecucao,
  processarIntencaoRollback,
  reconciliarIntencaoSomenteLeitura,
  resumirIntencoesSemDesfecho,
  retomarIntencoesRollbackPendentes,
} from "../../lib/automacao/rollback-intent.js";
import * as rollbackMod from "../../lib/automacao/rollback.js";
import type { BancoCurto } from "../../lib/automacao/awx-launch.js";

const audit = vi.mocked(recordAudit);
const escopo = { orgId: "org-1", environmentId: "env-1" };

type Estado = {
  status: string;
  userStatus: string;
  launches: number;
  escopos: unknown[][];
  updatesExec: string[];
  exec?: Record<string, unknown>;
};

function banco(estado: Estado): { db: BancoCurto; tx: postgres.TransactionSql } {
  const tx = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    if (q.includes("set_config")) {
      estado.escopos.push(values);
      return Promise.resolve([]);
    }
    if (q.includes("from automation_execution") && q.includes("partial_targets")) {
      return Promise.resolve(estado.exec ? [estado.exec] : []);
    }
    if (q.includes("from automation_playbook")) {
      return Promise.resolve([{
        rollback_declared: true,
        rollback_mode: "automatico",
        slug: "vlan-lab",
      }]);
    }
    if (q.includes("insert into automation_rollback_intent")) {
      return Promise.resolve([{ id: "intent-1" }]);
    }
    if (q.includes("update automation_plan")) return Promise.resolve([{ id: "plan-1" }]);
    if (q.includes("list_rollback_intents_pendentes")) {
      if (estado.status !== "pendente") return Promise.resolve([]);
      return Promise.resolve([{
        id: "intent-1",
        org_id: "org-1",
        environment_id: "env-1",
        execution_id: "exec-1",
        correlation_id: "corr-1",
      }]);
    }
    if (q.includes("for update")) {
      if (estado.status !== "pendente") return Promise.resolve([]);
      return Promise.resolve([{ id: "intent-1" }]);
    }
    if (q.includes("executed_by")) {
      return Promise.resolve([{ executed_by: "gestor-1" }]);
    }
    if (q.includes("from user_membership")) {
      return Promise.resolve([{
        role: "gestor",
        org_status: "ativa",
        unit_restriction: [],
        user_status: estado.userStatus,
      }]);
    }
    if (q.includes("set status = 'tentativa_iniciada'") && q.includes("pendente")) {
      if (estado.status !== "pendente") return Promise.resolve([]);
      estado.status = "tentativa_iniciada";
      return Promise.resolve([{ id: "intent-1" }]);
    }
    if (q.includes("set status = 'recusa_definitiva'")) {
      estado.status = "recusa_definitiva";
      return Promise.resolve([{ id: "intent-1" }]);
    }
    if (q.includes("set status = ") && q.includes("tentativa_iniciada")) {
      const novo = String(values[0]);
      if (estado.status === "tentativa_iniciada") estado.status = novo;
      return Promise.resolve([]);
    }
    if (q.includes("update automation_execution") && q.includes("set status")) {
      estado.updatesExec.push(String(values[0]));
      return Promise.resolve([{ id: "exec-1" }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  Object.assign(tx, {
    json: (v: unknown) => v,
    savepoint: (fn: (inner: postgres.TransactionSql) => Promise<unknown>) => fn(tx),
  });
  const db: BancoCurto = {
    begin: (fn) => fn(tx),
  };
  return { db, tx };
}

const pendente = {
  intentId: "intent-1",
  escopo,
  executionId: "exec-1",
  correlationId: "corr-1",
};

const criado = {
  id: "exec-rb",
  plan_id: "plan-1",
  playbook_id: "pb-1",
  window_id: null,
  status: "rollback_em_execucao" as const,
  awx_job_id: "job-rb",
  correlation_id: "corr-1:auto-rollback",
  compensates_execution_id: "exec-1",
};

describe("B-048 intenção de rollback", () => {
  beforeEach(() => {
    audit.mockReset();
    vi.restoreAllMocks();
  });

  it("callback e intenção nascem na mesma transação, e o launch fica fora dela", async () => {
    const estado: Estado = {
      status: "pendente",
      userStatus: "ativo",
      launches: 0,
      escopos: [],
      updatesExec: [],
      exec: {
        id: "exec-1",
        plan_id: "plan-1",
        playbook_id: "pb-1",
        status: "em_execucao",
        awx_job_id: "job-1",
        correlation_id: "corr-1",
        executed_by: "gestor-1",
        compensates_execution_id: null,
        partial_targets: null,
      },
    };
    const { tx } = banco(estado);
    let abertas = 0;
    const vigia: BancoCurto = {
      begin: async (fn) => {
        abertas += 1;
        try {
          return await fn(tx);
        } finally {
          abertas -= 1;
        }
      },
    };
    const spy = vi.spyOn(rollbackMod, "dispararRollback").mockImplementation(() => {
      expect(abertas).toBe(0);
      estado.launches += 1;
      return Promise.resolve(criado);
    });
    const gravado = await vigia.begin((inner) =>
      aplicarCallbackAwx(inner, escopo, {
        execution_id: "exec-1",
        awx_job_id: "job-1",
        status: "pos_checagem_falhou",
      }),
    );
    expect(spy).not.toHaveBeenCalled();
    expect(gravado?.intentId).toBe("intent-1");
    expect(estado.updatesExec).toContain("pos_checagem_falhou");
    await processarIntencaoRollback(vigia, gravado!);
    expect(estado.launches).toBe(1);
    expect(estado.status).toBe("launch_confirmado");
  });

  it("intenção pendente é retomada sem ter sido lançada", async () => {
    const estado: Estado = {
      status: "pendente",
      userStatus: "ativo",
      launches: 0,
      escopos: [],
      updatesExec: [],
    };
    const { db } = banco(estado);
    vi.spyOn(rollbackMod, "dispararRollback").mockImplementation(() => {
      estado.launches += 1;
      return Promise.resolve(criado);
    });
    await retomarIntencoesRollbackPendentes(db);
    expect(estado.launches).toBe(1);
    expect(estado.status).toBe("launch_confirmado");
    expect(estado.escopos.some((v) => v.includes("org-1") && v.includes("env-1"))).toBe(true);
  });

  it("dois consumidores não iniciam dois launches", async () => {
    const estado: Estado = {
      status: "pendente",
      userStatus: "ativo",
      launches: 0,
      escopos: [],
      updatesExec: [],
    };
    const { db } = banco(estado);
    vi.spyOn(rollbackMod, "dispararRollback").mockImplementation(() => {
      estado.launches += 1;
      return Promise.resolve(criado);
    });
    await Promise.all([
      processarIntencaoRollback(db, pendente),
      processarIntencaoRollback(db, pendente),
    ]);
    expect(estado.launches).toBe(1);
  });

  it("resultado incerto não gera outro launch", async () => {
    const estado: Estado = {
      status: "pendente",
      userStatus: "ativo",
      launches: 0,
      escopos: [],
      updatesExec: [],
    };
    const { db } = banco(estado);
    const spy = vi.spyOn(rollbackMod, "dispararRollback").mockImplementation(() => {
      estado.launches += 1;
      return Promise.reject(new DomainError(409, "launch_incerto"));
    });
    await processarIntencaoRollback(db, pendente);
    expect(estado.status).toBe("resultado_incerto");
    await processarIntencaoRollback(db, pendente);
    await retomarIntencoesRollbackPendentes(db);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("callback da compensação confirma a intenção e não reabre execução terminal", async () => {
    const estado: Estado = {
      status: "resultado_incerto",
      userStatus: "ativo",
      launches: 0,
      escopos: [],
      updatesExec: [],
    };
    const { tx } = banco(estado);
    const exec = {
      id: "exec-rb",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "rollback_concluido",
      awx_job_id: "job-rb",
      correlation_id: "corr-rb",
      executed_by: "gestor-1",
      compensates_execution_id: "exec-1",
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("from automation_execution")) return Promise.resolve([exec]);
      if (q.includes("launch_confirmado") && q.includes("resultado_incerto")) {
        if (estado.status === "resultado_incerto") estado.status = "launch_confirmado";
        return Promise.resolve([]);
      }
      return (tx as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { json: (v: unknown) => v, savepoint: async (cb: (s: postgres.TransactionSql) => Promise<unknown>) => cb(fn) });
    await aplicarCallbackAwx(fn, escopo, {
      execution_id: "exec-rb",
      awx_job_id: "job-rb",
      status: "rollback_concluido",
    });
    expect(exec.status).toBe("rollback_concluido");
    expect(estado.status).toBe("launch_confirmado");
  });

  it("autorização que deixou de valer impede o disparo e não fica pendente", async () => {
    const estado: Estado = {
      status: "pendente",
      userStatus: "suspenso",
      launches: 0,
      escopos: [],
      updatesExec: [],
    };
    const { db } = banco(estado);
    const spy = vi.spyOn(rollbackMod, "dispararRollback");
    await processarIntencaoRollback(db, pendente);
    expect(spy).not.toHaveBeenCalled();
    expect(estado.status).toBe("recusa_definitiva");
    await processarIntencaoRollback(db, pendente);
    expect(spy).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      escopo,
      expect.objectContaining({
        action: "automation.execution.denied",
        params: expect.objectContaining({ reason: "sem_acesso_ao_par" }) as Record<string, unknown>,
      }),
    );
  });
});

describe("leitura da intenção", () => {
  it("devolve só campos sanitizados e o diagnóstico do estado", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("compensates_execution_id") && q.includes("select compensates")) {
        return Promise.resolve([{ compensates_execution_id: null }]);
      }
      if (q.includes("from automation_rollback_intent")) {
        return Promise.resolve([{
          status: "resultado_incerto",
          created_at: new Date("2026-10-14T12:00:00Z"),
          updated_at: new Date("2026-10-14T12:05:00Z"),
          execution_id: "exec-1",
          correlation_id: "corr-1",
        }]);
      }
      if (q.includes("compensates_execution_id =")) {
        return Promise.resolve([{ id: "exec-rb" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    const vista = await lerIntencaoDaExecucao(tx, "exec-1");
    expect(vista && Object.keys(vista).sort()).toEqual([
      "compensation_execution_id",
      "correlation_id",
      "created_at",
      "diagnostico",
      "execution_id",
      "status",
      "updated_at",
    ]);
    expect(vista).toMatchObject({
      status: "resultado_incerto",
      execution_id: "exec-1",
      compensation_execution_id: "exec-rb",
      correlation_id: "corr-1",
      diagnostico: diagnosticoIntencao("resultado_incerto"),
    });
    expect(JSON.stringify(vista)).not.toMatch(/password|secret|token|extra_vars/i);
  });

  it("resume intenções sem desfecho sem limiar nem escrita", async () => {
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      queries.push(strings.join("?"));
      return Promise.resolve([{
        status: "resultado_incerto",
        total: 2,
        mais_antiga: new Date("2026-10-14T12:00:00.000Z"),
        atualizada_em: new Date("2026-10-14T12:05:00.000Z"),
      }]);
    }) as unknown as postgres.TransactionSql;

    const linhas = await resumirIntencoesSemDesfecho(tx);
    expect(linhas).toEqual([{
      status: "resultado_incerto",
      total: 2,
      mais_antiga: new Date("2026-10-14T12:00:00.000Z"),
      atualizada_em: new Date("2026-10-14T12:05:00.000Z"),
    }]);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain("pendente");
    expect(queries[0]).toContain("tentativa_iniciada");
    expect(queries[0]).toContain("resultado_incerto");
    expect(queries[0]).not.toMatch(/\b(insert|delete)\b|\bupdate\s/i);
    expect(queries[0]).not.toMatch(/interval|atras/i);
  });

  it("outro resultado vazio não devolve intenção", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(lerIntencaoDaExecucao(tx, "exec-alheia")).resolves.toBeNull();
  });
});

describe("reconciliação somente-leitura", () => {
  beforeEach(() => {
    audit.mockClear();
  });

  function banco(
    linhas: { id: string; awx_job_id: string | null }[],
    opcoes: { vinculo?: boolean; confirma?: boolean } = {},
  ) {
    const vinculo = opcoes.vinculo !== false;
    const confirma = opcoes.confirma !== false;
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      queries.push(q);
      if (q.includes("join automation_execution o")) {
        return Promise.resolve(vinculo ? [{ id: "intent-1" }] : []);
      }
      if (q.includes("c.compensates_execution_id")) return Promise.resolve(linhas);
      if (q.includes("launch_confirmado")) {
        return Promise.resolve(confirma ? [{ id: "intent-1" }] : []);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const db: BancoCurto = { begin: (fn) => fn(tx) };
    return { db, queries };
  }

  it("associa o job conhecido sem concluir o rollback", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }]);
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.resolve({ tipo: "identificado", id: "9001", executionId: "exec-rb" }),
    });
    expect(r).toBe("associado");
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(true);
    expect(queries.some((q) => q.includes("rollback_concluido"))).toBe(false);
    expect(queries.some((q) => q.includes("update automation_execution"))).toBe(false);
    expect(audit).not.toHaveBeenCalled();
  });

  it("execution_id ausente não associa só porque o número do job coincide", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }]);
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.resolve({ tipo: "identificado", id: "9001", executionId: null }),
    });
    expect(r).toBe("sem_vinculo");
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(false);
    expect(audit).not.toHaveBeenCalled();
  });

  it("outro par não vê o vínculo e não consulta o AWX", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }], { vinculo: false });
    let chamadas = 0;
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => {
        chamadas += 1;
        return Promise.resolve({ tipo: "identificado", id: "9001", executionId: "exec-rb" });
      },
    });
    expect(r).toBe("sem_vinculo");
    expect(chamadas).toBe(0);
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(false);
  });

  it("transição que não ocorreu não é tratada como associação", async () => {
    const { db } = banco([{ id: "exec-rb", awx_job_id: "9001" }], { confirma: false });
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.resolve({ tipo: "identificado", id: "9001", executionId: "exec-rb" }),
    });
    expect(r).toBe("inalterado");
    expect(audit).not.toHaveBeenCalled();
  });

  it("ausência na consulta mantém a incerteza", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }]);
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.resolve({ tipo: "ausente" }),
    });
    expect(r).toBe("ausente");
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(false);
  });

  it("mais de uma compensação não consulta o AWX", async () => {
    const { db } = banco([
      { id: "exec-rb", awx_job_id: "9001" },
      { id: "exec-rb-2", awx_job_id: "9002" },
    ]);
    let chamadas = 0;
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => {
        chamadas += 1;
        return Promise.resolve({ tipo: "identificado", id: "9001", executionId: null });
      },
    });
    expect(r).toBe("ambiguo");
    expect(chamadas).toBe(0);
  });

  it("AWX indisponível preserva o estado", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }]);
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.reject(new AwxClientError("awx_indisponivel")),
    });
    expect(r).toBe("indisponivel");
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(false);
  });

  it("sem awx_job_id não consulta e não prova que o launch não ocorreu", async () => {
    const { db } = banco([{ id: "exec-rb", awx_job_id: null }]);
    let chamadas = 0;
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => {
        chamadas += 1;
        return Promise.resolve({ tipo: "ausente" });
      },
    });
    expect(r).toBe("sem_job");
    expect(chamadas).toBe(0);
  });

  it("execution_id divergente não associa", async () => {
    const { db, queries } = banco([{ id: "exec-rb", awx_job_id: "9001" }]);
    const r = await reconciliarIntencaoSomenteLeitura(db, pendente, {
      obterJob: () => Promise.resolve({ tipo: "identificado", id: "9001", executionId: "outra" }),
    });
    expect(r).toBe("divergente");
    expect(queries.some((q) => q.includes("launch_confirmado"))).toBe(false);
  });
});
