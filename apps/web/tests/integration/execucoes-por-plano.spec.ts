import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { listExecutions } from "../../lib/automacao/serialize.js";

describe("consulta de execuções filtrada por plano", () => {
  let h: Harness;
  let orgA: string;
  let envA: string;
  let orgB: string;
  let envB: string;
  let plano: string;
  let idaRecente: string;

  const noPar = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org filtro a', 'org-filtro-a') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oA!.id}, 'lab', 'lab') returning id`;
    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org filtro b', 'org-filtro-b') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oB!.id}, 'lab', 'lab') returning id`;
    orgA = oA!.id;
    envA = eA!.id;
    orgB = oB!.id;
    envB = eB!.id;

    const [autor] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('filtro-autor', 'h') returning id`;
    const [executor] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('filtro-exec', 'h') returning id`;
    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan (
        org_id, environment_id, created_by, status, intent_text, plan_structured
      ) values (
        ${orgA}, ${envA}, ${autor!.id}, 'pos_checagem_falhou', 'filtro', '{}'::jsonb
      ) returning id`;
    const [outro] = await h.admin<{ id: string }[]>`
      insert into automation_plan (
        org_id, environment_id, created_by, status, intent_text, plan_structured
      ) values (
        ${orgA}, ${envA}, ${autor!.id}, 'executado', 'outro', '{}'::jsonb
      ) returning id`;
    const [playbook] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, awx_job_template_id, created_by
      ) values (
        ${orgA}, ${envA}, 'filtro-ida', 'Filtro', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'tmpl-filtro', ${autor!.id}
      ) returning id`;
    plano = plan!.id;

    const inserir = async (
      planId: string,
      quando: string,
      status: string,
      compensates: string | null,
    ) => {
      const [row] = await h.admin<{ id: string }[]>`
        insert into automation_execution (
          org_id, environment_id, plan_id, playbook_id, status, correlation_id,
          requested_by, executed_by, compensates_execution_id, created_at
        ) values (
          ${orgA}, ${envA}, ${planId}, ${playbook!.id}, ${status},
          ${`corr-${crypto.randomUUID()}`}, ${autor!.id}, ${executor!.id},
          ${compensates}, ${quando}::timestamptz
        ) returning id`;
      return row!.id;
    };

    const idaA = await inserir(plano, "2020-01-01T00:00:00Z", "pos_checagem_falhou", null);
    const idaB = await inserir(plano, "2020-01-01T00:00:00Z", "pos_checagem_falhou", null);
    idaRecente = idaA > idaB ? idaA : idaB;
    for (let i = 0; i < 50; i += 1) {
      await inserir(plano, "2024-01-01T00:00:00Z", "rollback_concluido", idaRecente);
    }
    for (let i = 0; i < 50; i += 1) {
      await inserir(outro!.id, "2025-01-01T00:00:00Z", "sucesso", null);
    }
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("encontra a ida fora das 50 globais e não deixa a compensação ocupar o lugar", async () => {
    const global = await noPar(orgA, envA, (tx) => listExecutions(tx, 1));
    expect(global.items).toHaveLength(50);
    expect(global.total).toBe(102);
    expect(global.items.some((item) => item.plan_id === plano)).toBe(false);

    const doPlano = await noPar(orgA, envA, (tx) => listExecutions(tx, 1, { planId: plano, somenteIda: false }));
    expect(doPlano.items).toHaveLength(50);
    expect(doPlano.items.every((item) => item.compensates_execution_id)).toBe(true);
    expect(doPlano.items.some((item) => item.id === idaRecente)).toBe(false);

    const idas = await noPar(orgA, envA, (tx) => listExecutions(tx, 1, { planId: plano, somenteIda: true }));
    expect(idas.total).toBe(2);
    expect(idas.items[0]?.id).toBe(idaRecente);
    expect(idas.items[0]?.status).toBe("pos_checagem_falhou");
    expect(idas.items[0]?.compensates_execution_id).toBeNull();
    expect(idas.items.every((item) => item.plan_id === plano && !item.compensates_execution_id)).toBe(true);
  });

  it("outro tenant não vê a execução do plano", async () => {
    const vista = await noPar(orgB, envB, (tx) => listExecutions(tx, 1, { planId: plano, somenteIda: true }));
    expect(vista).toEqual({ items: [], total: 0 });
    const global = await noPar(orgB, envB, (tx) => listExecutions(tx, 1));
    expect(global).toEqual({ items: [], total: 0 });
  });
});
