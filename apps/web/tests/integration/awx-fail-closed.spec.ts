import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { tentarLaunchAwx } from "@/lib/automacao/awx-launch.js";
import { AwxClientError } from "@/lib/automacao/awx-types.js";
import type { AwxClient } from "@/lib/automacao/awx-types.js";

/**
 * T935 · AWX mock indisponível → fail-closed: plano permanece `aprovado`,
 * zero linha em `automation_execution` (sem job órfão NetOps).
 * Sem Compose AWX — cliente injetado.
 */
describe("AWX mock indisponível — fail-closed (W6)", () => {
  let h: Harness;
  let org: string, env: string;
  let criador: string, executor: string;
  let planId: string, playbookId: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('awx-fc', 'awx-fc') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('criador-fc@t', 'h') returning id`;
    criador = c!.id;
    const [x] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('executor-fc@t', 'h') returning id`;
    executor = x!.id;

    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version, active)
      values (
        ${org}, ${env}, 'vlan-fc', 'VLAN FC', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'tmpl-down', ${criador}, 1, true
      ) returning id`;
    playbookId = pb!.id;

    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash)
      values (
        ${org}, ${env}, ${criador}, 'aprovado', 'piloto fail-closed',
        ${h.admin.json({
          target: "r1", action: "Propor: vlan", parameters: {},
          impact_summary: "x", estimated_risk: "medium",
        })},
        ${h.admin.json({ target: "r1" })}, 0, false, 'hash-awx-fc'
      ) returning id`;
    planId = plan!.id;
  }, 300_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("AWX down no assert → motor_indisponivel, plano aprovado, zero execução", async () => {
    const awx: AwxClient = {
      assertJobTemplateExists: () => Promise.reject(new AwxClientError("awx_indisponivel")),
      launch: () => Promise.reject(new Error("não deve lançar")),
    };

    const desfecho = await comEscopo((tx) =>
      tentarLaunchAwx(
        tx,
        { orgId: org, environmentId: env },
        {
          userId: executor,
          principal: { role: "gestor", unitRestriction: [] },
        },
        {
          planId,
          playbookId,
          credentialId: "00000000-0000-4000-8000-000000000099",
          windowId: null,
          executedBy: executor,
          correlationId: "corr-fc-down",
          extraVars: { vlan_id: 10 },
        },
        { awx },
      ),
    );

    expect(desfecho).toEqual({ ok: false, codigo: "motor_indisponivel" });

    const [plano] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${planId}`;
    expect(plano!.status).toBe("aprovado");

    const execs = await h.admin<{ id: string }[]>`
      select id from automation_execution where plan_id = ${planId}`;
    expect(execs).toHaveLength(0);

    const [denied] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'automation.execution.denied'
         and params_masked->>'correlation_id' = 'corr-fc-down'
       order by occurred_at desc limit 1`;
    expect(denied?.params_masked.reason).toBe("motor_indisponivel");
    expect(JSON.stringify(denied)).not.toMatch(/password|secret|token/i);
  });
});
