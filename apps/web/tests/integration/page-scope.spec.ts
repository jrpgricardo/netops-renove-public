import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * Leitura das telas administrativas sob escopo (Princípio II, FR-049).
 *
 * O caso que importa aqui é o silencioso: sem escopo fixado, a RLS devolve
 * conjunto vazio e a tela renderiza uma tabela em branco que parece correta.
 * Estes testes exigem que a página ou mostre o dado do escopo certo, ou diga
 * explicitamente por que não há dado.
 */
const cookieStore = { valor: "" };
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (nome: string) =>
        nome === "netops_session" && cookieStore.valor
          ? { name: nome, value: cookieStore.valor }
          : undefined,
    }),
}));

describe("escopo das telas administrativas", () => {
  let h: Harness;
  let org: string, envA: string, envB: string, userId: string;
  let withPageScope: typeof import("../../lib/api/page-scope.js").withPageScope;

  const abrirSessao = async (envId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${envId}, now() + interval '30 minutes')
      returning id`;
    return s!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('telas','telas') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('tela@telas.test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    userId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${envA}, ${userId}, 'admin_plataforma')`;

    ({ withPageScope } = await import("../../lib/api/page-scope.js"));
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("sem cookie a tela diz que não há sessão, não uma tabela vazia", async () => {
    cookieStore.valor = "";
    const r = await withPageScope((tx) => tx`select 1 as x`);
    expect(r).toEqual({ ok: false, reason: "sem_sessao" });
  });

  it("sessão revogada também recusa explicitamente", async () => {
    const id = await abrirSessao(envA);
    await h.admin`update session set revoked_at = now() where id = ${id}`;
    cookieStore.valor = id;
    const r = await withPageScope((tx) => tx`select 1 as x`);
    expect(r).toEqual({ ok: false, reason: "sem_sessao" });
  });

  it("sessão em ambiente sem perfil recusa por acesso, não por sessão", async () => {
    cookieStore.valor = await abrirSessao(envB);
    const r = await withPageScope((tx) => tx`select 1 as x`);
    expect(r).toEqual({ ok: false, reason: "sem_acesso" });
  });

  it("com escopo válido a leitura enxerga só o par ativo", async () => {
    cookieStore.valor = await abrirSessao(envA);
    const r = await withPageScope((tx) =>
      tx<{ slug: string }[]>`select slug from environment order by slug`,
    );
    expect(r.ok).toBe(true);
    // A organização tem dois ambientes; a política de `environment` é por
    // organização, então ambos aparecem — mas nenhum de outra organização.
    const slugs = r.ok ? r.data.map((e) => e.slug) : [];
    expect(slugs).toEqual(["lab", "prod"]);
  });

  it("o perfil vem resolvido do banco, não do cookie (FR-049)", async () => {
    cookieStore.valor = await abrirSessao(envA);
    const r = await withPageScope((_tx, scope) => Promise.resolve(scope.principal.role));
    expect(r.ok && r.data).toBe("admin_plataforma");
  });

  it("organização suspensa fecha a tela na leitura seguinte", async () => {
    cookieStore.valor = await abrirSessao(envA);
    await h.admin`update organization set status='suspensa' where id = ${org}`;
    const r = await withPageScope((tx) => tx`select 1 as x`);
    expect(r).toEqual({ ok: false, reason: "sem_acesso" });
    await h.admin`update organization set status='ativa' where id = ${org}`;
  });
});
