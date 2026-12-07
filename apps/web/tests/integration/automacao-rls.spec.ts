import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * RLS e invariantes de banco em automation_plan (D-5-07, SR-085, ck_auto_aprovacao).
 *
 * Fixture via admin; exercício via app com set_config. Triggers imutáveis
 * provados também pelo admin — a segunda barreira, como em audit-immutable.
 */
const PLAN_STRUCTURE = {
  target: "r1",
  action: "Propor: x",
  parameters: {},
  impact_summary: "revisão",
  estimated_risk: "medium",
} as const;

describe("RLS e invariantes de automation_plan", () => {
  let h: Harness;
  let org: string, env: string, criador: string, aprovador: string;
  let planoMutavel: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const inserirPlano = async (
    status: string,
    opts: { expiresAt?: string; approvedBy?: string | null } = {},
  ) => {
    const [p] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, approved_by, status, intent_text,
         plan_structured, expires_at)
      values (
        ${org}, ${env}, ${criador},
        ${opts.approvedBy ?? null}, ${status}, 'intenção rls',
        ${h.admin.json(PLAN_STRUCTURE)},
        ${opts.expiresAt ?? null}
      )
      returning id`;
    return p!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('auto-rls', 'auto-rls') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('criador@auto.test', 'h') returning id`;
    criador = c!.id;
    const [a] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('aprovador@auto.test', 'h') returning id`;
    aprovador = a!.id;
    planoMutavel = await inserirPlano("rascunho");
  }, 600_000);

  afterAll(async () => { await h?.stop(); }, 600_000);

  it("sem escopo devolve conjunto vazio", async () => {
    const linhas = await h.app<{ id: string }[]>`select id from automation_plan`;
    expect(linhas).toHaveLength(0);
  });

  it("a aplicação não tem UPDATE em colunas imutáveis", async () => {
    const cols = ["plan_structured", "intent_text", "created_by"] as const;
    for (const col of cols) {
      const [g] = await h.app<{ upd: boolean }[]>`
        select has_column_privilege(current_user, 'automation_plan', ${col}, 'UPDATE') as upd`;
      expect(g!.upd).toBe(false);
    }
  });

  it("trigger D-5-07 bloqueia UPDATE de plan_structured", async () => {
    await expect(
      h.admin`
        update automation_plan
           set plan_structured = ${h.admin.json({ ...PLAN_STRUCTURE, target: "r2" })}
         where id = ${planoMutavel}`,
    ).rejects.toThrow(/imutável \(D-5-07\)/);
  });

  it("trigger D-5-07 bloqueia UPDATE de intent_text", async () => {
    await expect(
      h.admin`update automation_plan set intent_text = 'alterado' where id = ${planoMutavel}`,
    ).rejects.toThrow(/imutável \(D-5-07\)/);
  });

  it("trigger D-5-07 bloqueia UPDATE de created_by", async () => {
    await expect(
      h.admin`update automation_plan set created_by = ${aprovador} where id = ${planoMutavel}`,
    ).rejects.toThrow(/imutável \(D-5-07\)/);
  });

  it("ADR-0039: trigger D-5-07 bloqueia UPDATE de sod_policy", async () => {
    await expect(
      h.admin`update automation_plan set sod_policy = 'lab_rbac' where id = ${planoMutavel}`,
    ).rejects.toThrow(/imutável \(D-5-07\)/);
  });

  it.each(["reprovado", "expirado", "cancelado"] as const)(
    "SR-085: status terminal %s não aceita nova transição",
    async (terminal) => {
      const id = await inserirPlano(terminal);
      await expect(
        comEscopo((tx) =>
          tx`update automation_plan set status = 'rascunho' where id = ${id}`,
        ),
      ).rejects.toThrow(/terminal imutável \(SR-085\)/);
    },
  );

  it("Corte B: aprovado deixa de ser terminal e aceita transição para em_execucao", async () => {
    const id = await inserirPlano("aprovado", { approvedBy: aprovador });
    await comEscopo((tx) =>
      tx`update automation_plan set status = 'em_execucao' where id = ${id}`,
    );
    const [linha] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${id}`;
    expect(linha!.status).toBe("em_execucao");
  });

  it("ck_auto_aprovacao rejeita INSERT com approved_by = created_by", async () => {
    await expect(
      h.admin`
        insert into automation_plan
          (org_id, environment_id, created_by, approved_by, status, intent_text, plan_structured)
        values (
          ${org}, ${env}, ${criador}, ${criador}, 'aprovado', 'auto-aprov',
          ${h.admin.json(PLAN_STRUCTURE)}
        )`,
    ).rejects.toThrow(/ck_auto_aprovacao|check constraint/i);
  });

  it("ck_auto_aprovacao rejeita UPDATE que iguala approved_by a created_by", async () => {
    const id = await inserirPlano("aguardando_aprovacao", { approvedBy: aprovador });
    await expect(
      comEscopo((tx) =>
        tx`update automation_plan set approved_by = ${criador} where id = ${id}`,
      ),
    ).rejects.toThrow(/ck_auto_aprovacao|check constraint/i);
  });

  it("ADR-0039: ck_auto_aprovacao permite approved_by = created_by sob sod_policy=lab_rbac", async () => {
    const [row] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, approved_by, status, intent_text,
         plan_structured, sod_policy)
      values (
        ${org}, ${env}, ${criador}, ${criador}, 'aprovado', 'auto-aprov-lab',
        ${h.admin.json(PLAN_STRUCTURE)}, 'lab_rbac'
      ) returning id`;
    expect(row?.id).toBeTruthy();
  });

  it("expire_automation_plans_due() expira plano vencido em aguardando_aprovacao", async () => {
    const vencido = await inserirPlano("aguardando_aprovacao", {
      expiresAt: "2020-01-01T00:00:00Z",
    });
    const expirados = await comEscopo((tx) =>
      tx<{ plan_id: string }[]>`select plan_id from expire_automation_plans_due()`,
    );
    expect(expirados.map((r) => r.plan_id)).toContain(vencido);
    const [linha] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${vencido}`;
    expect(linha!.status).toBe("expirado");
  });
});
