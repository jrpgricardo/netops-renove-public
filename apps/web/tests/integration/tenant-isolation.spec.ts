import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { auditedOperation, recordAudit } from "../../lib/audit/writer.js";
import { uuidV7 } from "../../lib/observability/correlation.js";

/**
 * T023 · Isolamento entre organizações e ambientes (SR-001, SC-005).
 *
 * Percorre os caminhos que o relatório de vazamento enumera: identificador
 * direto, busca, filtro, contagem e exportação. E faz pelo caminho real —
 * withScope e auditedOperation —, porque é isso que as rotas vão chamar.
 */
describe("isolamento entre organizações e ambientes", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA1: string, envA2: string, envB1: string;
  let userA: string;

  beforeAll(async () => {
    h = await startHarness();
    const mkOrg = async (slug: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${slug}, ${slug}) returning id`;
      return o!.id;
    };
    const mkEnv = async (org: string, slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug}) returning id`;
      return e!.id;
    };
    orgA = await mkOrg("org-a");
    orgB = await mkOrg("org-b");
    envA1 = await mkEnv(orgA, "producao");
    envA2 = await mkEnv(orgA, "laboratorio");
    envB1 = await mkEnv(orgB, "producao");

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('ana','h') returning id`;
    userA = u!.id;

    for (const [org, env, alias] of [
      [orgA, envA1, "cred-a-prod"],
      [orgA, envA2, "cred-a-lab"],
      [orgB, envB1, "cred-b-prod"],
    ] as const) {
      await h.admin`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
        values (${org}, ${env}, ${alias}, 'ssh_password', ${"netops/" + alias}, ${userA})`;
    }

    // Eventos em todos os escopos, para que contagens e exportações tenham o que vazar.
    for (const scope of [
      { orgId: orgA, environmentId: envA1 },
      { orgId: orgA, environmentId: envA2 },
      { orgId: orgB, environmentId: envB1 },
    ]) {
      await withScope(h.app, scope, (tx) =>
        recordAudit(tx, scope, {
          action: "auth.login",
          outcome: "sucesso",
          actorId: userA,
          correlationId: uuidV7(),
        }),
      );
    }
  }, 180_000);

  afterAll(async () => h?.stop());

  it("identificador direto de outra organização não retorna nada", async () => {
    const cred = await withScope(h.app, { orgId: orgB, environmentId: envB1 }, (tx) =>
      tx<{ id: string | null }[]>`
        select id from credential where alias = 'cred-a-prod'`,
    );
    expect(cred).toEqual([]);
  });

  it("identificador direto de outro ambiente da MESMA organização não retorna nada", async () => {
    const cred = await withScope(h.app, { orgId: orgA, environmentId: envA2 }, (tx) =>
      tx<{ id: string | null }[]>`
        select id from credential where alias = 'cred-a-prod'`,
    );
    expect(cred).toEqual([]);
  });

  it("busca não encontra registro de fora do escopo", async () => {
    const hits = await withScope(h.app, { orgId: orgB, environmentId: envB1 }, (tx) =>
      tx<{ n: string }[]>`
        select count(*)::text as n from credential
         where alias ilike '%cred%' or vault_path ilike '%cred-a%'`,
    );
    // Vê apenas a sua própria.
    expect(hits.map((r) => Number(r.n))).toEqual([1]);
  });

  it("contagem de eventos não revela a existência dos outros escopos", async () => {
    const counts = await withScope(h.app, { orgId: orgA, environmentId: envA1 }, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from audit_log`,
    );
    expect(counts.map((r) => Number(r.n))).toEqual([1]);
  });

  it("listar ambientes só mostra os da própria organização", async () => {
    const envs = await withScope(h.app, { orgId: orgA, environmentId: envA1 }, (tx) =>
      tx<{ slug: string }[]>`select slug from environment order by slug`,
    );
    expect(envs.map((r) => r.slug)).toEqual(["laboratorio", "producao"]);
  });

  it("operação escrita num escopo não aparece no outro", async () => {
    const cid = uuidV7();
    await withScope(h.app, { orgId: orgA, environmentId: envA1 }, (tx) =>
      auditedOperation(
        tx,
        { orgId: orgA, environmentId: envA1 },
        {
          action: "auth.login",
          outcome: "sucesso",
          actorId: userA,
          correlationId: cid,
          params: { login_attempted: "ana" },
        },
        (t) => t`select 1`,
      ),
    );
    const vistoPeloB = await withScope(h.app, { orgId: orgB, environmentId: envB1 }, (tx) =>
      tx<{ id: string | null }[]>`select id from audit_log where correlation_id = ${cid}`,
    );
    expect(vistoPeloB).toEqual([]);
  });
});
