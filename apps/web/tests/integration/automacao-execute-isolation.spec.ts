import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { executePlan } from "../../lib/automacao/execute.js";
import { tentarLaunchAwx } from "../../lib/automacao/awx-launch.js";
import { DomainError } from "../../lib/api/session.js";
import type { AwxClient } from "../../lib/automacao/awx-types.js";

/**
 * T946 · Isolamento / janela / segregação auditada (W7).
 * Fail-closed AWX já coberto em `awx-fail-closed.spec.ts` (W6).
 */

const PLAN = {
  target: "r1",
  action: "Propor: x",
  parameters: {},
  impact_summary: "revisão",
  estimated_risk: "medium",
} as const;

describe("execução W7 — janela e isolamento", () => {
  let h: Harness;
  let orgA: string, envA: string, userReq: string, userExec: string;
  let orgB: string, envB: string;
  let planA: string, playbookA: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('orga-w7', 'orga-w7') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oA!.id}, 'prod', 'prod') returning id`;
    orgA = oA!.id; envA = eA!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('orgb-w7', 'orgb-w7') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oB!.id}, 'prod', 'prod') returning id`;
    orgB = oB!.id; envB = eB!.id;

    const [uReq] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('req-w7@test', 'h') returning id`;
    const [uExec] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('exec-w7@test', 'h') returning id`;
    userReq = uReq!.id; userExec = uExec!.id;

    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash, approved_by)
      values (
        ${orgA}, ${envA}, ${userReq}, 'aprovado', 'intenção w7',
        ${h.admin.json(PLAN)}, ${h.admin.json({ target: "r1" })},
        0, false, 'hash-w7', ${userExec}
      ) returning id`;
    planA = plan!.id;

    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, risk, awx_job_template_id, active, version, created_by, rollback_declared
      ) values (
        ${orgA}, ${envA}, 'vlan-w7', 'VLAN W7', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'baixo', 'tmpl-w7', true, 1, ${userExec}, false
      ) returning id`;
    playbookA = pb!.id;
  }, 600_000);

  afterAll(async () => { await h?.stop(); }, 600_000);

  it("fora da janela → 409 fora_da_janela auditado (sobrevive ao commit)", async () => {
    let caught: unknown;
    await comEscopo(orgA, envA, async () => {
      try {
        await executePlan(
          h.app,
          { orgId: orgA, environmentId: envA },
          { userId: userExec, principal: { role: "gestor", unitRestriction: [] } },
          {
            planId: planA,
            playbookId: playbookA,
            windowId: "00000000-0000-4000-8000-000000000099",
          },
          "corr-fora",
        );
      } catch (e) {
        caught = e;
      }
    });
    expect(caught).toMatchObject({ status: 409, code: "fora_da_janela" });

    const [denied] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'automation.execution.denied'
         and params_masked->>'correlation_id' = 'corr-fora'
       order by occurred_at desc limit 1`;
    expect(denied?.params_masked.reason).toBe("fora_da_janela");
  });

  it("A não lê execução inexistente / de outro tenant (RLS)", async () => {
    const fake = "00000000-0000-4000-8000-0000000000bb";
    const rows = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from automation_execution where id = ${fake}`,
    );
    expect(rows).toHaveLength(0);

    const cross = await comEscopo(orgB, envB, (tx) =>
      tx<{ id: string }[]>`select id from automation_execution where plan_id = ${planA}`,
    );
    expect(cross).toHaveLength(0);
  });

  it("DomainError tipado na recusa de janela", async () => {
    try {
      await comEscopo(orgA, envA, () =>
        executePlan(
          h.app,
          { orgId: orgA, environmentId: envA },
          { userId: userExec, principal: { role: "gestor", unitRestriction: [] } },
          { planId: planA, playbookId: playbookA, windowId: null },
          "corr-sem-janela",
        ),
      );
      expect.unreachable("deveria falhar");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).code).toBe("fora_da_janela");
    }
  });

  it("segregação: solicitante = executor → denied auditado e plano permanece aprovado", async () => {
    const awx: AwxClient = {
      assertJobTemplateExists: () => Promise.resolve(),
      launch: () => Promise.reject(new Error("não deve lançar")),
    };

    const desfecho = await comEscopo(orgA, envA, (tx) =>
      tentarLaunchAwx(
        tx,
        { orgId: orgA, environmentId: envA },
        { userId: userReq, principal: { role: "gestor", unitRestriction: [] } },
        {
          planId: planA,
          playbookId: playbookA,
          credentialId: "00000000-0000-4000-8000-000000000099",
          windowId: null,
          executedBy: userReq,
          correlationId: "corr-segreg-w7",
          extraVars: {},
        },
        { awx },
      ),
    );
    expect(desfecho).toEqual({ ok: false, codigo: "segregacao_funcoes" });

    const [plano] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${planA}`;
    expect(plano!.status).toBe("aprovado");

    const [denied] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'automation.execution.denied'
         and params_masked->>'correlation_id' = 'corr-segreg-w7'
       order by occurred_at desc limit 1`;
    expect(denied?.params_masked.reason).toBe("segregacao_funcoes");
  });

  it("ADR-0039 lab_rbac: solicitante = executor permitido; default backfill é strict", async () => {
    const [planLab] = await h.admin<{ id: string; sod_policy: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash,
         approved_by, sod_policy)
      values (
        ${orgA}, ${envA}, ${userReq}, 'aprovado', 'intenção lab_rbac',
        ${h.admin.json(PLAN)}, ${h.admin.json({ target: "r1" })},
        0, false, 'hash-lab-rbac', ${userReq}, 'lab_rbac'
      ) returning id, sod_policy`;
    expect(planLab!.sod_policy).toBe("lab_rbac");

    const [planDefault] = await h.admin<{ sod_policy: string }[]>`
      select sod_policy from automation_plan where id = ${planA}`;
    expect(planDefault!.sod_policy).toBe("strict");

    const awx: AwxClient = {
      assertJobTemplateExists: () => Promise.resolve(),
      launch: () => Promise.resolve({ jobId: "99" }),
    };

    // Ponte de segredo falhará (credencial fake) — o que importa é NÃO retornar segregacao_funcoes.
    const desfecho = await comEscopo(orgA, envA, (tx) =>
      tentarLaunchAwx(
        tx,
        { orgId: orgA, environmentId: envA },
        { userId: userReq, principal: { role: "gestor", unitRestriction: [] } },
        {
          planId: planLab!.id,
          playbookId: playbookA,
          credentialId: "00000000-0000-4000-8000-000000000099",
          windowId: null,
          executedBy: userReq,
          correlationId: "corr-lab-rbac-w7",
          extraVars: {},
        },
        { awx },
      ),
    );
    expect(desfecho.ok === false ? desfecho.codigo : null).not.toBe("segregacao_funcoes");
  });
});
