import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T020 · Imutabilidade da trilha (FR-014, SR-004, SC-003).
 *
 * Duas barreiras, e o teste exercita as duas: o privilégio revogado e o
 * trigger de bloqueio. A redundância é deliberada — o trigger cobre o caso de
 * alguém devolver o privilégio numa migração futura sem perceber o que desfez.
 */
describe("audit_log é somente-adição", () => {
  let h: Harness;
  let org: string, env: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
    await h.admin`
      insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
      values (${org}, ${env}, 'user.create', 'sucesso', 'c-1', now() + interval '90 days')`;
  }, 180_000);

  afterAll(async () => h?.stop());

  it("a aplicação não tem privilégio de UPDATE nem DELETE", async () => {
    const [g] = await h.app<{ upd: boolean; del: boolean }[]>`
      select has_table_privilege(current_user,'audit_log','UPDATE') as upd,
             has_table_privilege(current_user,'audit_log','DELETE') as del`;
    expect(g?.upd).toBe(false);
    expect(g?.del).toBe(false);
  });

  it("UPDATE pela aplicação falha", async () => {
    await expect(
      h.app.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${org}, true)`;
        await tx`select set_config('app.current_env', ${env}, true)`;
        return tx`update audit_log set outcome = 'falha'`;
      }),
    ).rejects.toThrow();
  });

  it("DELETE pela aplicação falha", async () => {
    await expect(
      h.app.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${org}, true)`;
        await tx`select set_config('app.current_env', ${env}, true)`;
        return tx`delete from audit_log`;
      }),
    ).rejects.toThrow();
  });

  it("o trigger bloqueia mesmo o papel dono — a segunda barreira funciona", async () => {
    await expect(h.admin`update audit_log set outcome = 'falha'`).rejects.toThrow(
      /somente-adição/,
    );
    await expect(h.admin`delete from audit_log`).rejects.toThrow(/somente-adição/);
  });

  it("INSERT continua permitido: append-only, não read-only", async () => {
    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true)`;
      await tx`select set_config('app.current_env', ${env}, true)`;
      await tx`insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (${org}, ${env}, 'auth.login', 'sucesso', 'c-2', now() + interval '90 days')`;
    });
    const [c] = await h.admin<{ n: string }[]>`select count(*)::text as n from audit_log`;
    expect(Number(c?.n)).toBe(2);
  });
});
