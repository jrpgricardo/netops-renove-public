import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * Isolamento de planos de automação entre organizações (SR-001, ADR-0028).
 *
 * Quatro superfícies: identificador direto, listagem, contagem e insert
 * cross-tenant rejeitado pela RLS.
 */
const PLAN_STRUCTURE = {
  target: "r1",
  action: "Propor: x",
  parameters: {},
  impact_summary: "revisão",
  estimated_risk: "medium",
} as const;

describe("isolamento de planos de automação", () => {
  let h: Harness;
  let orgA: string, envA: string, planA: string, userA: string;
  let orgB: string, envB: string, planB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const criarPar = async (nome: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`auto@${nome}.test`}, 'h') returning id`;
    const [p] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured)
      values (
        ${o!.id}, ${e!.id}, ${u!.id}, 'rascunho', ${`intenção ${nome}`},
        ${h.admin.json(PLAN_STRUCTURE)}
      )
      returning id`;
    return { org: o!.id, env: e!.id, plan: p!.id, user: u!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, plan: planA, user: userA } = await criarPar("orga"));
    ({ org: orgB, env: envB, plan: planB } = await criarPar("orgb"));
  }, 600_000);

  afterAll(async () => { await h?.stop(); }, 600_000);

  it("por IDENTIFICADOR DIRETO: A não alcança plano de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from automation_plan where id = ${planB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só o próprio", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from automation_plan order by id`,
    );
    expect(linhas.map((l) => l.id)).toEqual([planA]);
  });

  it("por CONTAGEM: agregação não vaza existência alheia", async () => {
    const [linha] = await comEscopo(orgA, envA, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from automation_plan`,
    );
    expect(linha!.n).toBe("1");
  });

  it("A não consegue INSERIR plano no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into automation_plan
             (org_id, environment_id, created_by, status, intent_text, plan_structured)
           values (
             ${orgB}, ${envB}, ${userA}, 'rascunho', 'plantado',
             ${tx.json(PLAN_STRUCTURE)}
           )`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("A não consegue ALTERAR status do plano de B", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`update automation_plan set status = 'cancelado' where id = ${planB}`,
    );
    const [linha] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${planB}`;
    expect(linha!.status).toBe("rascunho");
  });

  it("intent_text de B não aparece para A", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ intent_text: string }[]>`select intent_text from automation_plan`,
    );
    expect(linhas.map((l) => l.intent_text)).not.toContain("intenção orgb");
    expect(linhas.map((l) => l.intent_text)).toContain("intenção orga");
  });

  it("o papel da aplicação NÃO tem DELETE em automation_plan", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'automation_plan', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });
});
