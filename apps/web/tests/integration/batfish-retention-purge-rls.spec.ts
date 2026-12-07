import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { segredoSintetico } from "../support/secrets.js";

/**
 * 0080/0081 · Políticas `batfish_snapshot_retention_purge*` não podem abrir
 * isolamento; o purge agendado (sem escopo de tenant) limpa configs expirados.
 */
describe("batfish_snapshot retention_purge — isolamento (0080/0081)", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA: string, envB: string;
  let userA: string;
  let snapB: string;
  let snapOldA: string;
  let snapOldB: string;
  let workspaceB: string;

  beforeAll(async () => {
    h = await startHarness();
    const senha = await hashPassword(segredoSintetico("bf-ret"));

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('bf-ret-a', ${`bf-ret-a-${Date.now()}`}) returning id`;
    orgA = oA!.id;
    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('bf-ret-b', ${`bf-ret-b-${Date.now()}`}) returning id`;
    orgB = oB!.id;

    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgA}, 'prod', 'prod') returning id`;
    envA = eA!.id;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgB}, 'prod', 'prod') returning id`;
    envB = eB!.id;

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values (${`bf-ret-${Date.now()}@test`}, ${senha})
      returning id`;
    userA = u!.id;

    const [wsB] = await h.admin<{ id: string }[]>`
      insert into batfish_workspace (org_id, environment_id, label, created_by)
      values (${orgB}, ${envB}, 'ws-b', ${userA}) returning id`;
    workspaceB = wsB!.id;
    const [sB] = await h.admin<{ id: string }[]>`
      insert into batfish_snapshot (
        org_id, environment_id, workspace_id, label, created_by, config_texts
      ) values (
        ${orgB}, ${envB}, ${workspaceB}, 'snap-b', ${userA},
        '{"r1":"hostname r1"}'::jsonb
      ) returning id`;
    snapB = sB!.id;

    const [wsOldA] = await h.admin<{ id: string }[]>`
      insert into batfish_workspace (org_id, environment_id, label, created_by)
      values (${orgA}, ${envA}, 'ws-old-a', ${userA}) returning id`;
    const [sOldA] = await h.admin<{ id: string }[]>`
      insert into batfish_snapshot (
        org_id, environment_id, workspace_id, label, created_by, config_texts, created_at
      ) values (
        ${orgA}, ${envA}, ${wsOldA!.id}, 'snap-old-a', ${userA},
        '{"r0":"hostname r0"}'::jsonb,
        now() - interval '10 days'
      ) returning id`;
    snapOldA = sOldA!.id;

    const [wsOldB] = await h.admin<{ id: string }[]>`
      insert into batfish_workspace (org_id, environment_id, label, created_by)
      values (${orgB}, ${envB}, 'ws-old-b', ${userA}) returning id`;
    const [sOldB] = await h.admin<{ id: string }[]>`
      insert into batfish_snapshot (
        org_id, environment_id, workspace_id, label, created_by, config_texts, created_at
      ) values (
        ${orgB}, ${envB}, ${wsOldB!.id}, 'snap-old-b', ${userA},
        '{"r2":"hostname r2"}'::jsonb,
        now() - interval '10 days'
      ) returning id`;
    snapOldB = sOldB!.id;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("netops_app com GUC ligado não lê snapshot de outra org", async () => {
    const rows = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgA}, true)`;
      await tx`select set_config('app.current_env', ${envA}, true)`;
      await tx`select set_config('app.retention_purge', 'on', true)`;
      return tx<{ id: string }[]>`
        select id from batfish_snapshot where id = ${snapB}::uuid`;
    });
    expect(rows).toEqual([]);
  });

  it("netops_app com GUC ligado não altera config_texts de outra org", async () => {
    const count = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgA}, true)`;
      await tx`select set_config('app.current_env', ${envA}, true)`;
      await tx`select set_config('app.retention_purge', 'on', true)`;
      const r = await tx`
        update batfish_snapshot
           set config_texts = '{}'::jsonb
         where id = ${snapB}::uuid`;
      return r.count;
    });
    expect(count).toBe(0);
    const [still] = await h.admin<{ cfg: string }[]>`
      select config_texts::text as cfg from batfish_snapshot where id = ${snapB}::uuid`;
    expect(still?.cfg).toContain("hostname r1");
  });

  it("INSERT cross-tenant é negado mesmo com política de retenção presente", async () => {
    await expect(
      h.app.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${orgA}, true)`;
        await tx`select set_config('app.current_env', ${envA}, true)`;
        await tx`
          insert into batfish_snapshot (
            org_id, environment_id, workspace_id, label, created_by, config_texts
          ) values (
            ${orgB}, ${envB}, ${workspaceB},
            'intruso', ${userA}, '{}'::jsonb
          )`;
      }),
    ).rejects.toThrow();
  });

  it("purge sem escopo de tenant limpa configs antigos em múltiplas orgs", async () => {
    // Scheduler chama a função sem current_org/current_env.
    const n = await h.app.begin(async (tx) => {
      const [r] = await tx<{ n: number }[]>`
        select purge_batfish_config_texts_due() as n`;
      return r!.n;
    });
    expect(n).toBeGreaterThanOrEqual(2);

    const [a] = await h.admin<{ cfg: string }[]>`
      select config_texts::text as cfg from batfish_snapshot where id = ${snapOldA}::uuid`;
    const [b] = await h.admin<{ cfg: string }[]>`
      select config_texts::text as cfg from batfish_snapshot where id = ${snapOldB}::uuid`;
    expect(a?.cfg).toBe("{}");
    expect(b?.cfg).toBe("{}");
  });
});
