import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { uuidV7 } from "../../lib/observability/correlation.js";

/**
 * T611 · Isolamento entre organizações e ambientes para o Copiloto (SR-004, SR-013).
 *
 * Mesma disciplina de `tenant-isolation.spec.ts`: identificador direto,
 * busca, contagem e listagem, pelo caminho real (`withScope`). Cobre as três
 * entidades novas do Incremento 4 (`data-model.md`): `copilot_conversation`,
 * `copilot_message`, `copilot_query_audit`.
 *
 * DEPENDE da migração `0029_copilot_views.sql` (T608, já aplicada). O
 * nome das colunas de escopo segue a convenção JÁ EM VIGOR desde 0002_rls.sql
 * (`org_id`/`environment_id`), a mesma de `credential`, `alert`, `connector` e
 * `device` — não o `organization_id` usado apenas na prosa de `data-model.md`.
 * Divergir da convenção do resto do schema criaria uma segunda forma de
 * nomear a mesma coisa sem necessidade nenhuma.
 */
describe("isolamento entre organizações e ambientes — Copiloto", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA: string, envB: string, userA: string, userB: string;
  let convA: string, convB: string;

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
  const mkUser = async (login: string) => {
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${login}, 'h') returning id`;
    return u!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    orgA = await mkOrg("copilot-org-a");
    orgB = await mkOrg("copilot-org-b");
    envA = await mkEnv(orgA, "prod");
    envB = await mkEnv(orgB, "prod");
    userA = await mkUser("copilot-a@test");
    userB = await mkUser("copilot-b@test");

    const [ca] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title)
      values (${orgA}, ${envA}, ${userA}, 'conversa-a-unica') returning id`;
    convA = ca!.id;
    const [cb] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title)
      values (${orgB}, ${envB}, ${userB}, 'conversa-b-unica') returning id`;
    convB = cb!.id;

    await h.admin`
      insert into copilot_message (conversation_id, org_id, environment_id, role, content_markdown, correlation_id)
      values (${convA}, ${orgA}, ${envA}, 'user', 'pergunta de A', ${uuidV7()})`;
    await h.admin`
      insert into copilot_message (conversation_id, org_id, environment_id, role, content_markdown, correlation_id)
      values (${convB}, ${orgB}, ${envB}, 'user', 'pergunta de B', ${uuidV7()})`;

    for (const [org, env, user] of [[orgA, envA, userA], [orgB, envB, userB]] as const) {
      await h.admin`
        insert into copilot_query_audit
          (org_id, environment_id, user_id, correlation_id, domains_requested, domains_granted, outcome, latency_ms)
        values (${org}, ${env}, ${user}, ${uuidV7()}, ${["device"]}, ${["device"]}, 'sucesso', 120)`;
    }
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("identificador direto de outra organização não retorna conversa", async () => {
    const r = await withScope(h.app, { orgId: orgB, environmentId: envB }, (tx) =>
      tx<{ id: string }[]>`select id from copilot_conversation where id = ${convA}`,
    );
    expect(r).toEqual([]);
  });

  it("busca por título não encontra conversa de outra organização", async () => {
    const r = await withScope(h.app, { orgId: orgB, environmentId: envB }, (tx) =>
      tx<{ title: string }[]>`
        select title from copilot_conversation where title ilike '%conversa%'`,
    );
    expect(r.map((x) => x.title)).toEqual(["conversa-b-unica"]);
  });

  it("contagem de conversas não revela a existência da outra organização", async () => {
    const r = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from copilot_conversation`,
    );
    expect(r.map((x) => Number(x.n))).toEqual([1]);
  });

  it("mensagem de conversa alheia não aparece, mesmo referenciando o conversation_id certo", async () => {
    const r = await withScope(h.app, { orgId: orgB, environmentId: envB }, (tx) =>
      tx<{ id: string }[]>`
        select id from copilot_message where conversation_id = ${convA}`,
    );
    expect(r).toEqual([]);
  });

  it("listagem de mensagens só mostra as da própria organização e ambiente", async () => {
    const r = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ content_markdown: string }[]>`select content_markdown from copilot_message`,
    );
    expect(r.map((x) => x.content_markdown)).toEqual(["pergunta de A"]);
  });

  it("copilot_query_audit não vaza contagem entre organizações (SR-013)", async () => {
    const r = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from copilot_query_audit`,
    );
    expect(r.map((x) => Number(x.n))).toEqual([1]);
  });

  it("mesma organização, ambiente diferente: conversa de outro ambiente não aparece", async () => {
    const envA2 = await mkEnv(orgA, "laboratorio");
    const [outraConv] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title)
      values (${orgA}, ${envA2}, ${userA}, 'conversa-a-lab') returning id`;

    const r = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ id: string }[]>`select id from copilot_conversation where id = ${outraConv!.id}`,
    );
    expect(r).toEqual([]);
  });
});
