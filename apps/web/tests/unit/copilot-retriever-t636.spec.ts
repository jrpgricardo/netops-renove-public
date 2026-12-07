import { describe, expect, it } from "vitest";
import type postgres from "postgres";
import { resolveGenericRetriever } from "../../lib/copilot/retrievers/generic.js";
import type { CopilotDomain } from "../../lib/copilot/types.js";

type TxMock = postgres.TransactionSql & {
  unsafe: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
};

function txReturning(rows: Record<string, unknown>[]): TxMock {
  const handler = (() => Promise.resolve(rows)) as unknown as postgres.TransactionSql;
  return Object.assign(handler, {
    unsafe: () => Promise.resolve(rows),
  }) as TxMock;
}

function txCapturing(onSql: (sql: string) => void, rows: Record<string, unknown>[] = []): TxMock {
  const handler = (() => Promise.resolve(rows)) as unknown as postgres.TransactionSql;
  return Object.assign(handler, {
    unsafe: (sql: string) => {
      onSql(sql);
      return Promise.resolve(rows);
    },
  }) as TxMock;
}

const gestor = { role: "gestor" as const, unitRestriction: [] as const };
/** Papel fictício fora da matriz → decide() nega (caminho permission_denied). */
const semPerfil = { role: "inexistente" as "gestor", unitRestriction: [] as const };

describe("resolveGenericRetriever — T636 domínios novos", () => {
  it("negado por RBAC não consulta a view", async () => {
    let unsafeCalls = 0;
    const tx = txCapturing(() => {
      unsafeCalls += 1;
    });
    const r = await resolveGenericRetriever(tx, semPerfil, {
      domain: "automation_job",
      deviceId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    });
    expect(unsafeCalls).toBe(0);
    expect(r.unavailable[0]?.reason).toBe("permission_denied");
  });

  it.each([
    {
      domain: "config_diff" as CopilotDomain,
      row: {
        id: "dev-1",
        device_id: "dev-1",
        device_name: "sw-core",
        oxidized_node: "sw-core.lab",
        note: "Metadado Oxidized",
        observed_at: new Date().toISOString(),
      },
      hostOrIp: "sw-core",
      expectText: /Vínculo Oxidized/,
    },
    {
      domain: "automation_job" as CopilotDomain,
      row: {
        id: "exec-1",
        plan_id: "plan-1",
        status: "sucesso",
        note: "Execução sucesso",
        observed_at: new Date().toISOString(),
      },
      deviceId: "exec-1",
      expectText: /Job de automação/,
    },
    {
      domain: "incident" as CopilotDomain,
      row: {
        id: "inc-1",
        title: "Link down",
        severity: "alta",
        status: "aberto",
        note: "Link down",
        observed_at: new Date().toISOString(),
      },
      deviceId: "inc-1",
      expectText: /Incidente "Link down"/,
    },
    {
      domain: "docs" as CopilotDomain,
      row: {
        id: "copiloto",
        title: "Runbook Copiloto",
        note: "somente consulta",
        observed_at: new Date().toISOString(),
      },
      expectText: /Documentação "Runbook Copiloto"/,
    },
  ])("monta fato para $domain", async ({ domain, row, expectText, deviceId, hostOrIp }) => {
    const params = {
      domain,
      ...(deviceId !== undefined ? { deviceId } : {}),
      ...(hostOrIp !== undefined ? { hostOrIp } : {}),
    };
    const r = await resolveGenericRetriever(txReturning([row]), gestor, params);
    expect(r.facts).toHaveLength(1);
    expect(r.facts[0]!.text).toMatch(expectText);
    expect(r.sources[0]!.type).toBe(domain);
  });

  it("config_diff filtra por deviceId sem cast uuid (view text)", async () => {
    let captured = "";
    const tx = txCapturing(
      (sql) => {
        captured = sql;
      },
      [
        {
          id: "d1",
          device_id: "d1",
          device_name: "r1",
          observed_at: new Date().toISOString(),
        },
      ],
    );
    await resolveGenericRetriever(tx, gestor, {
      domain: "config_diff",
      deviceId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    });
    expect(captured).toMatch(/device_id = \$1/);
    expect(captured).not.toMatch(/::uuid/);
  });

  it("not_found quando a view não devolve linhas", async () => {
    const r = await resolveGenericRetriever(txReturning([]), gestor, {
      domain: "docs",
    });
    expect(r.facts).toEqual([]);
    expect(r.unavailable[0]?.reason).toBe("not_found");
  });

  it("marca stale_data quando observed_at tem mais de 7 dias", async () => {
    const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const r = await resolveGenericRetriever(
      txReturning([
        {
          id: "old-doc",
          title: "Doc antiga",
          note: "resumo",
          observed_at: old,
        },
      ]),
      gestor,
      { domain: "docs" },
    );
    expect(r.facts[0]!.text).toMatch(/histórico/);
    expect(r.unavailable.some((u) => u.reason === "stale_data")).toBe(true);
  });

  it("config_diff por hostOrIp monta ILIKE sem ::uuid", async () => {
    let captured = "";
    const tx = txCapturing((sql) => {
      captured = sql;
    });
    await resolveGenericRetriever(tx, gestor, {
      domain: "config_diff",
      hostOrIp: "edge",
    });
    expect(captured).toMatch(/device_name ilike/);
    expect(captured).not.toMatch(/::uuid/);
  });

  it("automation_job sem entidade não filtra por id", async () => {
    let captured = "";
    const tx = txCapturing((sql) => {
      captured = sql;
    });
    await resolveGenericRetriever(tx, gestor, { domain: "automation_job" });
    expect(captured).toMatch(/from copilot_v_automation_job/);
    expect(captured).not.toMatch(/where/);
  });
});
