import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

vi.mock("../../lib/automacao/awx-secret-bridge.js", () => ({
  resolverSegredoParaLaunch: vi.fn(),
}));

import { recordAudit } from "../../lib/audit/writer.js";
import { resolverSegredoParaLaunch } from "../../lib/automacao/awx-secret-bridge.js";
import {
  lancarExecucaoForaDaTransacao,
  lancarRollbackForaDaTransacao,
  tentarLaunchAwx,
  type BancoCurto,
} from "../../lib/automacao/awx-launch.js";
import { DomainError } from "../../lib/api/session.js";
import { AwxClientError } from "../../lib/automacao/awx-types.js";
import type { AwxClient } from "../../lib/automacao/awx-types.js";

const audit = vi.mocked(recordAudit);
const ponte = vi.mocked(resolverSegredoParaLaunch);

const scope = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "gestor-1",
  principal: { role: "gestor" as const, unitRestriction: [] as const },
};

const SEGREDO = "nao-deve-aparecer-em-audit-nem-persistencia";

/**
 * T935 · AWX indisponível depois do INSERT → execução fechada em falhou, plano permanece aprovado.
 * T936 · Varredura: zero segredo na trilha.
 */
describe("tentarLaunchAwx fail-closed (W6)", () => {
  let planStatus: string;
  let inserts: unknown[];
  let execStatus: string | null;

  beforeEach(() => {
    audit.mockReset();
    ponte.mockReset();
    planStatus = "aprovado";
    inserts = [];
    execStatus = null;
  });

  function makeTx(opts: {
    playbook?: { id: string; active: boolean; awx_job_template_id: string } | null;
    sod_policy?: "lab_rbac" | "strict";
  }): postgres.TransactionSql {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("from automation_plan")) {
        return Promise.resolve([
          {
            id: "plan-1",
            status: planStatus,
            created_by: "req-1",
            sod_policy: opts.sod_policy ?? "strict",
          },
        ]);
      }
      if (sql.includes("from automation_playbook")) {
        return Promise.resolve(
          opts.playbook === null
            ? []
            : [opts.playbook ?? {
                id: "pb-1",
                active: true,
                awx_job_template_id: "tmpl-1",
              }],
        );
      }
      if (sql.includes("insert into automation_execution")) {
        inserts.push("execution");
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (sql.includes("update automation_execution")) {
        const gravado = values.find((v) => v === "falhou" || v === "rollback_falhou");
        if (typeof gravado === "string") execStatus = gravado;
        return Promise.resolve([]);
      }
      if (sql.includes("update automation_plan")) {
        planStatus = "em_execucao";
        return Promise.resolve([{ id: "plan-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    return fn;
  }

  const pedido = {
    planId: "plan-1",
    playbookId: "pb-1",
    credentialId: "cred-1",
    windowId: null,
    executedBy: "gestor-1",
    correlationId: "corr-launch",
    extraVars: { vlan_id: 20 },
  };

  const assinador = {
    sign: () => Promise.resolve("vault:v1:AAAA"),
    latestVersion: () => Promise.resolve(1),
  };

  const depsOk = {
    awx: {
      assertJobTemplateExists: () => Promise.resolve(),
      launch: (p: { deviceSecret?: { fields?: Record<string, string> }; callbackClaim?: string }) => {
        expect(p.deviceSecret?.fields?.password ?? p.deviceSecret?.fields?.token).toBe(SEGREDO);
        expect(p.callbackClaim).toBeTruthy();
        return Promise.resolve({ jobId: "job-77" });
      },
    } as AwxClient,
    assinador,
    callbackAudiencia: "netops-awx-lab:callback",
  };

  it("AWX down no launch → motor_indisponivel; execução já inserida sem job", async () => {
    ponte.mockResolvedValue({
      ok: true,
      segredo: { credentialId: "cred-1", authMethod: "ssh_password", fields: { password: SEGREDO } },
    });
    const awx: AwxClient = {
      assertJobTemplateExists: () => Promise.resolve(),
      launch: () => Promise.reject(new AwxClientError("awx_indisponivel")),
    };

    const r = await tentarLaunchAwx(makeTx({}), scope, ator, pedido, {
      awx,
      assinador,
      callbackAudiencia: "netops-awx-lab:callback",
    });
    expect(r).toEqual({ ok: false, codigo: "motor_indisponivel" });
    // Opção A: INSERT precede launch — linha existe sem awx_job_id.
    expect(inserts).toEqual(["execution"]);
    expect(planStatus).toBe("aprovado");
    expect(execStatus).toBe("falhou");

    const serial = JSON.stringify(audit.mock.calls);
    expect(serial).not.toContain(SEGREDO);
    expect(
      audit.mock.calls.some((c) => c[2].action === "automation.execution.denied"),
    ).toBe(true);
  });

  it("template AWX inexistente → playbook_nao_catalogado sem launch", async () => {
    const awx: AwxClient = {
      assertJobTemplateExists: () =>
        Promise.reject(new AwxClientError("job_template_inexistente")),
      launch: () => Promise.reject(new Error("não deve chamar launch")),
    };
    const r = await tentarLaunchAwx(makeTx({}), scope, ator, pedido, { awx });
    expect(r).toEqual({ ok: false, codigo: "playbook_nao_catalogado" });
    expect(ponte).not.toHaveBeenCalled();
    expect(planStatus).toBe("aprovado");
  });

  it("plano já terminal não volta a em_execucao", async () => {
    ponte.mockResolvedValue({
      ok: true,
      segredo: { credentialId: "cred-1", authMethod: "api_token", fields: { token: SEGREDO } },
    });
    const tx = makeTx({});
    const original = tx as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>;
    const wrapped = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("update automation_plan")) return Promise.resolve([]);
      return original(strings, ...values);
    }) as unknown as postgres.TransactionSql;
    await expect(
      tentarLaunchAwx(wrapped, scope, ator, pedido, depsOk),
    ).rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
    expect(
      audit.mock.calls.some((c) => c[2].action === "automation.execution.started"),
    ).toBe(false);
  });

  it("sucesso persiste execução e promove plano", async () => {
    ponte.mockResolvedValue({
      ok: true,
      segredo: { credentialId: "cred-1", authMethod: "api_token", fields: { token: SEGREDO } },
    });
    const r = await tentarLaunchAwx(makeTx({}), scope, ator, pedido, depsOk);
    expect(r).toEqual({
      ok: true,
      executionId: "exec-1",
      awxJobId: "job-77",
      status: "em_execucao",
    });
    expect(inserts).toEqual(["execution"]);
    expect(planStatus).toBe("em_execucao");
    const serial = JSON.stringify(audit.mock.calls);
    expect(serial).not.toContain(SEGREDO);
  });

  it("segregação: executor = solicitante → segregacao_funcoes", async () => {
    const r = await tentarLaunchAwx(
      makeTx({}),
      scope,
      ator,
      { ...pedido, executedBy: "req-1" },
      {
        awx: {
          assertJobTemplateExists: () => Promise.resolve(),
          launch: () => Promise.reject(new Error("não")),
        },
      },
    );
    expect(r).toEqual({ ok: false, codigo: "segregacao_funcoes" });
    expect(ponte).not.toHaveBeenCalled();
    expect(planStatus).toBe("aprovado");
  });

  it("ADR-0039 lab_rbac: executor = solicitante permitido", async () => {
    ponte.mockResolvedValue({
      ok: true,
      segredo: { credentialId: "cred-1", authMethod: "api_token", fields: { token: SEGREDO } },
    });
    const r = await tentarLaunchAwx(
      makeTx({ sod_policy: "lab_rbac" }),
      scope,
      ator,
      { ...pedido, executedBy: "req-1" },
      depsOk,
    );
    expect(r).toEqual({
      ok: true,
      executionId: "exec-1",
      awxJobId: "job-77",
      status: "em_execucao",
    });
  });

  it("playbook inativo → playbook_inativo", async () => {
    const r = await tentarLaunchAwx(
      makeTx({ playbook: { id: "pb-1", active: false, awx_job_template_id: "t" } }),
      scope,
      ator,
      pedido,
      {
        awx: {
          assertJobTemplateExists: () => Promise.resolve(),
          launch: () => Promise.reject(new Error("não")),
        },
      },
    );
    expect(r).toEqual({ ok: false, codigo: "playbook_inativo" });
    expect(planStatus).toBe("aprovado");
  });

  it("playbook ausente → playbook_nao_catalogado", async () => {
    const r = await tentarLaunchAwx(makeTx({ playbook: null }), scope, ator, pedido, {
      awx: {
        assertJobTemplateExists: () => Promise.resolve(),
        launch: () => Promise.reject(new Error("não")),
      },
    });
    expect(r).toEqual({ ok: false, codigo: "playbook_nao_catalogado" });
  });

  it("ponte negada propaga motivo sem chamar AWX launch", async () => {
    ponte.mockResolvedValue({ ok: false, motivo: "credencial_inexistente" });
    const launch = vi.fn();
    const r = await tentarLaunchAwx(makeTx({}), scope, ator, pedido, {
      awx: {
        assertJobTemplateExists: () => Promise.resolve(),
        launch: launch as AwxClient["launch"],
      },
    });
    expect(r).toEqual({ ok: false, codigo: "credencial_inexistente" });
    expect(launch).not.toHaveBeenCalled();
  });
});

describe("lancarExecucaoForaDaTransacao", () => {
  const pedido = {
    planId: "plan-1",
    playbookId: "pb-1",
    credentialId: "cred-1",
    windowId: null,
    executedBy: "gestor-1",
    correlationId: "corr-fases",
    extraVars: { vlan_id: 20 },
  };
  const assinador = {
    sign: () => Promise.resolve("vault:v1:AAAA"),
    latestVersion: () => Promise.resolve(1),
  };

  function cenario() {
    const estado = {
      planStatus: "aprovado",
      execStatus: null as string | null,
      jobId: null as string | null,
      incerto: false,
      inserts: 0,
      depth: 0,
      launchDepth: -1,
      escopos: [] as string[],
    };
    const tx = Object.assign(
      (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (sql.includes("set_config")) {
          estado.escopos.push(`${String(values[0])}:${String(values[1])}`);
          return Promise.resolve([]);
        }
        if (sql.includes("from automation_plan")) {
          return Promise.resolve([{
            id: "plan-1",
            status: estado.planStatus,
            created_by: "req-1",
            sod_policy: "strict",
          }]);
        }
        if (sql.includes("from automation_playbook")) {
          return Promise.resolve([{
            id: "pb-1",
            active: true,
            awx_job_template_id: "tmpl-1",
          }]);
        }
        if (sql.includes("insert into automation_execution")) {
          estado.inserts += 1;
          estado.execStatus = "em_execucao";
          estado.jobId = null;
          return Promise.resolve([{ id: "exec-1" }]);
        }
        if (sql.includes("update automation_plan") && sql.includes("set status = 'aprovado'")) {
          if (estado.planStatus === "em_execucao") estado.planStatus = "aprovado";
          return Promise.resolve([]);
        }
        if (sql.includes("update automation_plan") && sql.includes("status = 'aprovado'")) {
          if (estado.planStatus !== "aprovado") return Promise.resolve([]);
          estado.planStatus = "em_execucao";
          return Promise.resolve([{ id: "plan-1" }]);
        }
        if (sql.includes("from automation_execution")) {
          if (!estado.execStatus) return Promise.resolve([]);
          return Promise.resolve([{
            id: "exec-1",
            status: estado.execStatus,
            awx_job_id: estado.jobId,
          }]);
        }
        if (sql.includes("update automation_execution") && sql.includes("'falhou'")) {
          if (estado.execStatus === "em_execucao" && !estado.jobId) {
            estado.execStatus = "falhou";
            return Promise.resolve([{ id: "exec-1" }]);
          }
          return Promise.resolve([]);
        }
        if (sql.includes("timeout_at")) {
          if (estado.execStatus === "em_execucao" && !estado.jobId) {
            estado.incerto = true;
            return Promise.resolve([{ id: "exec-1" }]);
          }
          return Promise.resolve([]);
        }
        if (sql.includes("update automation_execution") && sql.includes("awx_job_id")) {
          const novo = String(values[0]);
          if (estado.execStatus === "em_execucao" && (!estado.jobId || estado.jobId === novo)) {
            estado.jobId = novo;
            return Promise.resolve([{ id: "exec-1" }]);
          }
          return Promise.resolve([]);
        }
        return Promise.resolve([]);
      },
      { json: (v: unknown) => v },
    );
    const db = {
      begin: async <T>(fn: (inner: typeof tx) => Promise<T>): Promise<T> => {
        estado.depth += 1;
        try {
          return await fn(tx);
        } finally {
          estado.depth -= 1;
        }
      },
    };
    return { estado, db: db as unknown as BancoCurto };
  }

  beforeEach(() => {
    audit.mockReset();
    ponte.mockReset();
    ponte.mockResolvedValue({
      ok: true,
      segredo: {
        credentialId: "cred-1",
        authMethod: "ssh_password",
        fields: { password: SEGREDO },
      },
    });
  });

  function depsDe(
    launch: AwxClient["launch"],
    assert: AwxClient["assertJobTemplateExists"] = () => Promise.resolve(),
  ) {
    return {
      awx: { assertJobTemplateExists: assert, launch },
      assinador,
      callbackAudiencia: "netops-awx-lab:callback",
    };
  }

  it("persiste a execução antes do launch e chama o HTTP fora da transação", async () => {
    const { estado, db } = cenario();
    const r = await lancarExecucaoForaDaTransacao(db, scope, ator, pedido, depsDe(() => {
      estado.launchDepth = estado.depth;
      expect(estado.inserts).toBe(1);
      expect(estado.planStatus).toBe("em_execucao");
      return Promise.resolve({ jobId: "job-77" });
    }));
    expect(r).toEqual({
      ok: true,
      executionId: "exec-1",
      awxJobId: "job-77",
      status: "em_execucao",
    });
    expect(estado.launchDepth).toBe(0);
    expect(estado.jobId).toBe("job-77");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.execution.started")).toBe(true);
    expect(new Set(estado.escopos)).toEqual(new Set(["org-1:env-1"]));
    expect(estado.escopos.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(SEGREDO);
  });

  it("recusa a segunda execução sem novo launch", async () => {
    const { estado, db } = cenario();
    let chamadas = 0;
    const deps = depsDe(() => {
      chamadas += 1;
      return Promise.resolve({ jobId: "job-77" });
    });
    await lancarExecucaoForaDaTransacao(db, scope, ator, pedido, deps);
    await expect(
      lancarExecucaoForaDaTransacao(db, scope, ator, pedido, deps),
    ).rejects.toBeInstanceOf(DomainError);
    expect(chamadas).toBe(1);
    expect(estado.planStatus).toBe("em_execucao");
  });

  it("falha definitiva fecha a execução sem started", async () => {
    const { estado, db } = cenario();
    const launch = vi.fn();
    const r = await lancarExecucaoForaDaTransacao(
      db,
      scope,
      ator,
      pedido,
      depsDe(launch as AwxClient["launch"], () => Promise.reject(new AwxClientError("job_template_inexistente"))),
    );
    expect(r).toEqual({ ok: false, codigo: "playbook_nao_catalogado" });
    expect(launch).not.toHaveBeenCalled();
    expect(estado.execStatus).toBe("falhou");
    expect(estado.planStatus).toBe("aprovado");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.execution.started")).toBe(false);
    expect(audit.mock.calls.some((c) => {
      const params = c[2].params as { reason?: string };
      return params.reason === "playbook_nao_catalogado";
    })).toBe(true);
  });

  it("timeout deixa resultado incerto e não relança", async () => {
    const { estado, db } = cenario();
    let chamadas = 0;
    const deps = depsDe(() => {
      chamadas += 1;
      return Promise.reject(new AwxClientError("awx_indisponivel"));
    });
    const r = await lancarExecucaoForaDaTransacao(db, scope, ator, pedido, deps);
    expect(r).toEqual({ ok: false, codigo: "launch_incerto" });
    expect(estado.execStatus).toBe("em_execucao");
    expect(estado.jobId).toBeNull();
    expect(estado.incerto).toBe(true);
    expect(estado.planStatus).toBe("em_execucao");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.execution.started")).toBe(false);
    await expect(
      lancarExecucaoForaDaTransacao(db, scope, ator, pedido, deps),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
    expect(chamadas).toBe(1);
  });

  it("não sobrescreve callback que chegou antes do desfecho", async () => {
    const { estado, db } = cenario();
    const r = await lancarExecucaoForaDaTransacao(db, scope, ator, pedido, depsDe(() => {
      estado.execStatus = "sucesso";
      estado.jobId = "job-cb";
      return Promise.resolve({ jobId: "job-77" });
    }));
    expect(r).toMatchObject({ ok: true, status: "sucesso", awxJobId: "job-cb" });
    expect(estado.jobId).toBe("job-cb");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.execution.started")).toBe(false);
  });
});

describe("lancarRollbackForaDaTransacao", () => {
  const pedido = {
    planId: "plan-1",
    playbookId: "pb-rb",
    credentialId: "cred-1",
    windowId: null,
    executedBy: "gestor-1",
    correlationId: "corr-rb",
    extraVars: { rollback: true },
    compensatesExecutionId: "exec-orig",
  };
  const assinador = {
    sign: () => Promise.resolve("vault:v1:AAAA"),
    latestVersion: () => Promise.resolve(1),
  };

  function cenarioRollback() {
    const estado = {
      planStatus: "pos_checagem_falhou",
      origemStatus: "pos_checagem_falhou",
      compStatus: null as string | null,
      jobId: null as string | null,
      incerto: false,
      inserts: 0,
      depth: 0,
      launchDepth: -1,
      escopos: [] as string[],
    };
    const tx = Object.assign(
      (strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join("?");
        if (sql.includes("set_config")) {
          estado.escopos.push(`${String(values[0])}:${String(values[1])}`);
          return Promise.resolve([]);
        }
        if (sql.includes("from automation_plan")) {
          return Promise.resolve([{
            id: "plan-1",
            status: estado.planStatus,
            created_by: "req-1",
            sod_policy: "strict",
          }]);
        }
        if (sql.includes("from automation_playbook")) {
          return Promise.resolve([{
            id: "pb-rb",
            active: true,
            awx_job_template_id: "tmpl-rb",
          }]);
        }
        if (sql.includes("insert into automation_execution")) {
          estado.inserts += 1;
          estado.compStatus = "rollback_em_execucao";
          estado.jobId = null;
          return Promise.resolve([{ id: "exec-rb" }]);
        }
        if (sql.includes("from automation_execution") && !sql.includes("awx_job_id")) {
          return Promise.resolve([{ id: "exec-orig", status: estado.origemStatus }]);
        }
        if (sql.includes("from automation_execution")) {
          if (!estado.compStatus) return Promise.resolve([]);
          return Promise.resolve([{
            id: "exec-rb",
            status: estado.compStatus,
            awx_job_id: estado.jobId,
          }]);
        }
        if (sql.includes("set status = 'rollback_pendente'")) {
          if (estado.origemStatus !== "pos_checagem_falhou") return Promise.resolve([]);
          estado.origemStatus = "rollback_pendente";
          return Promise.resolve([{ id: "exec-orig" }]);
        }
        if (sql.includes("set status = 'pos_checagem_falhou'")) {
          if (estado.origemStatus === "rollback_pendente") estado.origemStatus = "pos_checagem_falhou";
          return Promise.resolve([]);
        }
        if (sql.includes("rollback_falhou")) {
          if (estado.compStatus === "rollback_em_execucao" && !estado.jobId) {
            estado.compStatus = "rollback_falhou";
            return Promise.resolve([{ id: "exec-rb" }]);
          }
          return Promise.resolve([]);
        }
        if (sql.includes("timeout_at")) {
          if (estado.compStatus === "rollback_em_execucao" && !estado.jobId) {
            estado.incerto = true;
            return Promise.resolve([{ id: "exec-rb" }]);
          }
          return Promise.resolve([]);
        }
        if (sql.includes("update automation_execution") && sql.includes("awx_job_id")) {
          const novo = String(values[0]);
          if (
            estado.compStatus === "rollback_em_execucao"
            && (!estado.jobId || estado.jobId === novo)
          ) {
            estado.jobId = novo;
            return Promise.resolve([{ id: "exec-rb" }]);
          }
          return Promise.resolve([]);
        }
        return Promise.resolve([]);
      },
      { json: (v: unknown) => v },
    );
    const db = {
      begin: async <T>(fn: (inner: typeof tx) => Promise<T>): Promise<T> => {
        estado.depth += 1;
        try {
          return await fn(tx);
        } finally {
          estado.depth -= 1;
        }
      },
    };
    return { estado, db: db as unknown as BancoCurto };
  }

  beforeEach(() => {
    audit.mockReset();
    ponte.mockReset();
    ponte.mockResolvedValue({
      ok: true,
      segredo: {
        credentialId: "cred-1",
        authMethod: "ssh_password",
        fields: { password: SEGREDO },
      },
    });
  });

  function depsDe(
    launch: AwxClient["launch"],
    assert: AwxClient["assertJobTemplateExists"] = () => Promise.resolve(),
  ) {
    return {
      awx: { assertJobTemplateExists: assert, launch },
      assinador,
      callbackAudiencia: "netops-awx-lab:callback",
    };
  }

  it("persiste a compensação antes do HTTP e fora da transação", async () => {
    const { estado, db } = cenarioRollback();
    const r = await lancarRollbackForaDaTransacao(db, scope, ator, pedido, depsDe(() => {
      estado.launchDepth = estado.depth;
      expect(estado.inserts).toBe(1);
      expect(estado.origemStatus).toBe("rollback_pendente");
      expect(estado.compStatus).toBe("rollback_em_execucao");
      return Promise.resolve({ jobId: "job-rb" });
    }));
    expect(r).toMatchObject({
      ok: true,
      executionId: "exec-rb",
      awxJobId: "job-rb",
      status: "rollback_em_execucao",
    });
    expect(estado.launchDepth).toBe(0);
    expect(estado.compStatus).not.toBe("rollback_concluido");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.rollback.started")).toBe(true);
    expect(new Set(estado.escopos)).toEqual(new Set(["org-1:env-1"]));
    expect(JSON.stringify(audit.mock.calls)).not.toContain(SEGREDO);
  });

  it("recusa o segundo rollback sem novo launch", async () => {
    const { estado, db } = cenarioRollback();
    let chamadas = 0;
    const deps = depsDe(() => {
      chamadas += 1;
      return Promise.resolve({ jobId: "job-rb" });
    });
    await lancarRollbackForaDaTransacao(db, scope, ator, pedido, deps);
    await expect(
      lancarRollbackForaDaTransacao(db, scope, ator, pedido, deps),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
    expect(chamadas).toBe(1);
    expect(estado.origemStatus).toBe("rollback_pendente");
  });

  it("recusa definitiva marca rollback_falhou e devolve a ida", async () => {
    const { estado, db } = cenarioRollback();
    const launch = vi.fn();
    const r = await lancarRollbackForaDaTransacao(
      db,
      scope,
      ator,
      pedido,
      depsDe(
        launch as AwxClient["launch"],
        () => Promise.reject(new AwxClientError("job_template_inexistente")),
      ),
    );
    expect(r).toEqual({ ok: false, codigo: "playbook_nao_catalogado" });
    expect(launch).not.toHaveBeenCalled();
    expect(estado.compStatus).toBe("rollback_falhou");
    expect(estado.origemStatus).toBe("pos_checagem_falhou");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.rollback.started")).toBe(false);
  });

  it("timeout deixa launch_incerto e não relança", async () => {
    const { estado, db } = cenarioRollback();
    let chamadas = 0;
    const deps = depsDe(() => {
      chamadas += 1;
      return Promise.reject(new AwxClientError("awx_indisponivel"));
    });
    const r = await lancarRollbackForaDaTransacao(db, scope, ator, pedido, deps);
    expect(r).toEqual({ ok: false, codigo: "launch_incerto" });
    expect(estado.compStatus).toBe("rollback_em_execucao");
    expect(estado.origemStatus).toBe("rollback_pendente");
    expect(estado.incerto).toBe(true);
    expect(audit.mock.calls.some((c) => c[2].action === "automation.rollback.started")).toBe(false);
    await expect(
      lancarRollbackForaDaTransacao(db, scope, ator, pedido, deps),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
    expect(chamadas).toBe(1);
  });

  it("não sobrescreve callback antecipado da compensação", async () => {
    const { estado, db } = cenarioRollback();
    const r = await lancarRollbackForaDaTransacao(db, scope, ator, pedido, depsDe(() => {
      estado.compStatus = "rollback_concluido";
      estado.jobId = "job-cb";
      return Promise.resolve({ jobId: "job-rb" });
    }));
    expect(r).toMatchObject({ ok: true, status: "rollback_concluido", awxJobId: "job-cb" });
    expect(estado.jobId).toBe("job-cb");
    expect(audit.mock.calls.some((c) => c[2].action === "automation.rollback.started")).toBe(false);
  });
});
