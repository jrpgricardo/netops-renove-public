import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { lerIntencaoDaExecucao } from "../../lib/automacao/rollback-intent.js";

describe("B-048 isolamento da intenção de rollback", () => {
  let h: Harness;
  let orgA: string;
  let envA: string;
  let orgB: string;
  let envB: string;
  let executionA: string;

  beforeAll(async () => {
    h = await startHarness();
    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org b048 a', 'org-b048-a') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oA!.id}, 'lab', 'lab') returning id`;
    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org b048 b', 'org-b048-b') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oB!.id}, 'lab', 'lab') returning id`;
    orgA = oA!.id;
    envA = eA!.id;
    orgB = oB!.id;
    envB = eB!.id;

    const [autor] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('b048-autor', 'h') returning id`;
    const [executor] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('b048-exec', 'h') returning id`;
    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan (
        org_id, environment_id, created_by, status, intent_text, plan_structured, approved_by
      ) values (
        ${orgA}, ${envA}, ${autor!.id}, 'pos_checagem_falhou', 'b048', '{}'::jsonb, ${executor!.id}
      ) returning id`;
    const [playbook] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, awx_job_template_id, created_by
      ) values (
        ${orgA}, ${envA}, 'b048-ida', 'B048', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'tmpl-b048', ${autor!.id}
      ) returning id`;
    const [exec] = await h.admin<{ id: string }[]>`
      insert into automation_execution (
        org_id, environment_id, plan_id, playbook_id, status, correlation_id,
        requested_by, executed_by
      ) values (
        ${orgA}, ${envA}, ${plan!.id}, ${playbook!.id}, 'pos_checagem_falhou', 'corr-b048',
        ${autor!.id}, ${executor!.id}
      ) returning id`;
    executionA = exec!.id;
    await h.admin`
      insert into automation_rollback_intent (
        org_id, environment_id, execution_id, correlation_id, status
      ) values (
        ${orgA}, ${envA}, ${executionA}, 'corr-b048', 'pendente'
      )`;
  }, 120_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("a organização B não vê nem toma a intenção da A", async () => {
    const vistaB = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgB}, true),
                      set_config('app.current_env', ${envB}, true)`;
      const lidas = await tx<{ id: string }[]>`
        select id from automation_rollback_intent where execution_id = ${executionA}`;
      const tomadas = await tx<{ id: string }[]>`
        update automation_rollback_intent
           set status = 'tentativa_iniciada', updated_at = now()
         where execution_id = ${executionA}
           and status = 'pendente'
        returning id`;
      return { lidas: lidas.length, tomadas: tomadas.length };
    });
    expect(vistaB).toEqual({ lidas: 0, tomadas: 0 });

    const vistaA = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgA}, true),
                      set_config('app.current_env', ${envA}, true)`;
      const lidas = await tx<{ status: string }[]>`
        select status from automation_rollback_intent where execution_id = ${executionA}`;
      return lidas[0]?.status;
    });
    expect(vistaA).toBe("pendente");

    const lista = await h.app<{ execution_id: string }[]>`
      select execution_id from list_rollback_intents_pendentes()`;
    expect(lista.map((linha) => linha.execution_id)).toContain(executionA);

    const alheia = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgB}, true),
                      set_config('app.current_env', ${envB}, true)`;
      return lerIntencaoDaExecucao(tx, executionA);
    });
    const propria = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgA}, true),
                      set_config('app.current_env', ${envA}, true)`;
      return lerIntencaoDaExecucao(tx, executionA);
    });
    expect(alheia).toBeNull();
    expect(propria?.status).toBe("pendente");
    expect(propria?.execution_id).toBe(executionA);
    expect(propria?.correlation_id).toBe("corr-b048");
  });

  it("a mesma execução não ganha uma segunda intenção", async () => {
    await expect(h.admin`
      insert into automation_rollback_intent (
        org_id, environment_id, execution_id, correlation_id, status
      ) values (
        ${orgA}, ${envA}, ${executionA}, 'corr-b048', 'pendente'
      )`).rejects.toThrow(/duplicate key|unique/i);
  });
});
