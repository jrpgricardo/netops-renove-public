import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T926 · Isolamento e invariantes Corte B (catálogo, execução, janela, limites).
 * Sem cliente AWX — apenas persistência + RLS + constraints do piloto.
 */
const PLAN_STRUCTURE = {
  target: "r1",
  action: "Propor: x",
  parameters: {},
  impact_summary: "revisão",
  estimated_risk: "medium",
} as const;

describe("isolamento Corte B — playbook / execução / limites", () => {
  let h: Harness;
  let orgA: string, envA: string, orgB: string, envB: string;
  let criador: string, executor: string;

  const comEscopo = (org: string, env: string) =>
    <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
      h.app.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${org}, true),
                        set_config('app.current_env', ${env}, true)`;
        return fn(tx);
      });

  beforeAll(async () => {
    h = await startHarness();
    const [oa] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('auto-b-a', 'auto-b-a') returning id`;
    orgA = oa!.id;
    const [ea] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgA}, 'prod', 'prod') returning id`;
    envA = ea!.id;
    const [ob] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('auto-b-b', 'auto-b-b') returning id`;
    orgB = ob!.id;
    const [eb] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgB}, 'prod', 'prod') returning id`;
    envB = eb!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('criador-b@t', 'h') returning id`;
    criador = c!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('executor-b@t', 'h') returning id`;
    executor = e!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("por IDENTIFICADOR DIRETO: A não alcança playbook de B", async () => {
    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version)
      values (
        ${orgB}, ${envB}, 'pb-b', 'Play B', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'jt-1', ${criador}, 1
      )
      returning id`;
    const linhas = await comEscopo(orgA, envA)(
      (tx) => tx<{ id: string }[]>`select id from automation_playbook where id = ${pb!.id}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("A não consegue INSERIR playbook no par de B", async () => {
    await expect(
      comEscopo(orgA, envA)(
        (tx) => tx`
          insert into automation_playbook
            (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
             awx_job_template_id, created_by, version)
          values (
            ${orgB}, ${envB}, 'invasao', 'x', 'vlan', 'vlan',
            ARRAY['cisco_ios_xe']::text[], 'jt-x', ${criador}, 1
          )`,
      ),
    ).rejects.toThrow();
  });

  it("piloto rejeita vendor/classe fora de cisco_ios_xe/vlan e fortios/firewall_policy", async () => {
    await expect(
      h.admin`
        insert into automation_vendor_write_limit
          (org_id, environment_id, vendor, command_class, allowed)
        values (${orgA}, ${envA}, 'juniper_junos', 'routing', true)`,
    ).rejects.toThrow(/ck_automation_vendor_write_limit_piloto|check constraint/i);
  });

  it("piloto aceita cisco_ios_xe+vlan, fortios+firewall_policy|address_object e routeros+vlan", async () => {
    await h.admin`
      insert into automation_vendor_write_limit
        (org_id, environment_id, vendor, command_class, allowed, updated_by)
      values
        (${orgA}, ${envA}, 'cisco_ios_xe', 'vlan', true, ${executor}),
        (${orgA}, ${envA}, 'fortios', 'firewall_policy', true, ${executor}),
        (${orgA}, ${envA}, 'fortios', 'address_object', true, ${executor}),
        (${orgA}, ${envA}, 'routeros', 'vlan', true, ${executor})
      on conflict do nothing`;
    const linhas = await comEscopo(orgA, envA)(
      (tx) =>
        tx<{ vendor: string; command_class: string }[]>`
          select vendor, command_class from automation_vendor_write_limit
          order by vendor, command_class`,
    );
    expect(linhas).toEqual(
      expect.arrayContaining([
        { vendor: "cisco_ios_xe", command_class: "vlan" },
        { vendor: "fortios", command_class: "address_object" },
        { vendor: "fortios", command_class: "firewall_policy" },
        { vendor: "routeros", command_class: "vlan" },
      ]),
    );
  });

  it("segregação D-5-B-02: executed_by = plan.created_by é rejeitado", async () => {
    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, approved_by, status, intent_text, plan_structured)
      values (
        ${orgA}, ${envA}, ${criador}, ${executor}, 'aprovado', 'exec',
        ${h.admin.json(PLAN_STRUCTURE)}
      )
      returning id`;
    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version)
      values (
        ${orgA}, ${envA}, 'pb-seg', 'Seg', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'jt-seg', ${criador}, 1
      )
      returning id`;
    await expect(
      h.admin`
        insert into automation_execution
          (org_id, environment_id, plan_id, playbook_id, correlation_id,
           requested_by, executed_by)
        values (
          ${orgA}, ${envA}, ${plan!.id}, ${pb!.id}, 'corr-seg',
          ${executor}, ${criador}
        )`,
    ).rejects.toThrow(/D-5-B-02|solicitante/i);
  });

  it("ADR-0039: sob sod_policy=lab_rbac, executed_by = plan.created_by é permitido", async () => {
    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, approved_by, status, intent_text,
         plan_structured, sod_policy)
      values (
        ${orgA}, ${envA}, ${criador}, ${criador}, 'aprovado', 'exec-lab-rbac',
        ${h.admin.json(PLAN_STRUCTURE)}, 'lab_rbac'
      )
      returning id`;
    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version)
      values (
        ${orgA}, ${envA}, 'pb-lab-rbac', 'Lab RBAC', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'jt-lab-rbac', ${criador}, 1
      )
      returning id`;
    const [ex] = await comEscopo(orgA, envA)(
      (tx) =>
        tx<{ id: string; status: string }[]>`
          insert into automation_execution
            (org_id, environment_id, plan_id, playbook_id, correlation_id,
             requested_by, executed_by)
          values (
            ${orgA}, ${envA}, ${plan!.id}, ${pb!.id}, 'corr-lab-rbac',
            ${criador}, ${criador}
          )
          returning id, status`,
    );
    expect(ex!.status).toBe("enfileirado");
  });

  it("executor distinto do solicitante consegue enfileirar execução", async () => {
    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, approved_by, status, intent_text, plan_structured)
      values (
        ${orgA}, ${envA}, ${criador}, ${executor}, 'aprovado', 'ok',
        ${h.admin.json(PLAN_STRUCTURE)}
      )
      returning id`;
    const [pb] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version)
      values (
        ${orgA}, ${envA}, 'pb-ok', 'Ok', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'jt-ok', ${criador}, 1
      )
      returning id`;
    const [ex] = await comEscopo(orgA, envA)(
      (tx) =>
        tx<{ id: string; status: string }[]>`
          insert into automation_execution
            (org_id, environment_id, plan_id, playbook_id, correlation_id,
             requested_by, executed_by)
          values (
            ${orgA}, ${envA}, ${plan!.id}, ${pb!.id}, 'corr-ok',
            ${executor}, ${executor}
          )
          returning id, status`,
    );
    expect(ex!.status).toBe("enfileirado");
  });

  it("playbook fora do piloto de plataformas é rejeitado", async () => {
    await expect(
      h.admin`
        insert into automation_playbook
          (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
           awx_job_template_id, created_by, version)
        values (
          ${orgA}, ${envA}, 'pb-bad', 'Bad', 'acl', 'vlan',
          ARRAY['juniper_junos']::text[], 'jt-bad', ${criador}, 1
        )`,
    ).rejects.toThrow(/piloto|D-5-B-06/i);
  });

  it("DELETE em automation_execution é negado à aplicação", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'automation_execution', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });
});
