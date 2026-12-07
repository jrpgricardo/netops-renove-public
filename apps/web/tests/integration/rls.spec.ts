import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T019 · Isolamento por RLS (FR-004, SR-001, SC-005).
 *
 * O que este teste realmente prova: que esquecer o escopo devolve VAZIO, e não
 * dado de outro cliente. É a diferença entre um modo de falha seguro e um
 * vazamento silencioso, e só é demonstrável contra PostgreSQL real — um dublê
 * provaria apenas que o dublê funciona.
 */
describe("RLS sobre organização e ambiente", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA1: string, envA2: string, envB1: string;

  beforeAll(async () => {
    h = await startHarness();
    const mk = async (slug: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${slug}, ${slug}) returning id`;
      return o!.id;
    };
    const mkEnv = async (org: string, slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug}) returning id`;
      return e!.id;
    };
    orgA = await mk("org-a");
    orgB = await mk("org-b");
    envA1 = await mkEnv(orgA, "producao");
    envA2 = await mkEnv(orgA, "laboratorio");
    envB1 = await mkEnv(orgB, "producao");

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('dono','x') returning id`;
    for (const [org, env, alias] of [
      [orgA, envA1, "cred-a-prod"],
      [orgA, envA2, "cred-a-lab"],
      [orgB, envB1, "cred-b-prod"],
    ] as const) {
      await h.admin`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
        values (${org}, ${env}, ${alias}, 'ssh_password', ${"netops/" + alias}, ${u!.id})`;
    }
  }, 180_000);

  afterAll(async () => h?.stop());

  const asScope = async (org: string, env: string) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true)`;
      await tx`select set_config('app.current_env', ${env}, true)`;
      return tx<{ alias: string }[]>`select alias from credential order by alias`;
    });

  it("devolve apenas o ambiente ativo", async () => {
    expect((await asScope(orgA, envA1)).map((r) => r.alias)).toEqual(["cred-a-prod"]);
    expect((await asScope(orgA, envA2)).map((r) => r.alias)).toEqual(["cred-a-lab"]);
  });

  it("não atravessa organizações", async () => {
    expect((await asScope(orgB, envB1)).map((r) => r.alias)).toEqual(["cred-b-prod"]);
  });

  it("par organização e ambiente cruzado devolve vazio, não erro", async () => {
    // orgA com o ambiente de orgB: a política usa AND estrito.
    expect(await asScope(orgA, envB1)).toEqual([]);
  });

  it("SEM ESCOPO devolve vazio — o esquecimento falha fechado", async () => {
    const rows = await h.app`select alias from credential`;
    expect(rows).toEqual([]);
  });

  it("escopo pela metade também devolve vazio", async () => {
    const rows = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${orgA}, true)`;
      return tx`select alias from credential`;
    });
    expect(rows).toEqual([]);
  });

  it("o papel da aplicação não tem BYPASSRLS", async () => {
    const [r] = await h.app<{ rolbypassrls: boolean }[]>`
      select rolbypassrls from pg_roles where rolname = current_user`;
    expect(r?.rolbypassrls).toBe(false);
  });
});
