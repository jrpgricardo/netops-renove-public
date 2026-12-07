import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * Rotas administrativas contra banco real (T033–T036, FR-002, FR-003, FR-008,
 * FR-011, FR-049, FR-050, SR-014).
 *
 * Os handlers são chamados como o Next os chama: um `Request` de verdade,
 * cookie de sessão de verdade, resposta de verdade. Testar a função interna e
 * confiar que a rota a chama certo deixaria de fora justamente a fiação —
 * que é onde uma autorização esquecida vive.
 *
 * As rotas importam o pool de `lib/db/client.js`, que lê DATABASE_URL na
 * importação. Por isso o import é dinâmico, depois do container subir.
 */
describe("rotas administrativas", () => {
  let h: Harness;
  let org: string, envA: string, envB: string;
  let adminId: string, leitorId: string;
  let rotas: {
    environments: typeof import("../../app/api/environments/route.js");
    units: typeof import("../../app/api/operational-units/route.js");
    users: typeof import("../../app/api/users/route.js");
    membership: typeof import("../../app/api/users/[id]/membership/route.js");
    logout: typeof import("../../app/api/auth/logout/route.js");
  };

  /** Cria uma sessão válida e devolve o cookie pronto para o cabeçalho. */
  const abrirSessao = async (userId: string, envId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${envId}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.headers ?? {}),
      },
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('rotas','rotas') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");

    const mkUser = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      return u!.id;
    };
    adminId = await mkUser("admin@rotas.test");
    leitorId = await mkUser("leitor@rotas.test");

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${envA}, ${adminId}, 'admin_plataforma'),
        (${org}, ${envB}, ${adminId}, 'admin_plataforma'),
        (${org}, ${envA}, ${leitorId}, 'leitor')`;

    rotas = {
      environments: await import("../../app/api/environments/route.js"),
      units: await import("../../app/api/operational-units/route.js"),
      users: await import("../../app/api/users/route.js"),
      membership: await import("../../app/api/users/[id]/membership/route.js"),
      logout: await import("../../app/api/auth/logout/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  describe("autenticação e escopo (FR-049, SR-014)", () => {
    it("sem cookie de sessão: 401 sem detalhe", async () => {
      const r = await rotas.environments.GET(req("/api/environments"));
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "autenticacao_necessaria" });
    });

    it("sessão revogada deixa de valer na requisição seguinte (FR-007)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      expect((await rotas.environments.GET(req("/api/environments", { cookie }))).status).toBe(200);

      const id = cookie.split("=")[1]!;
      await h.admin`update session set revoked_at = now() where id = ${id}`;
      expect((await rotas.environments.GET(req("/api/environments", { cookie }))).status).toBe(401);
    });

    it("organização suspensa derruba a requisição sem tocar na sessão (FR-049)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      await h.admin`update organization set status='suspensa' where id = ${org}`;
      const r = await rotas.environments.GET(req("/api/environments", { cookie }));
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "acesso_negado" });
      await h.admin`update organization set status='ativa' where id = ${org}`;
    });

    it("a resposta carrega o identificador de correlação (Princípio VI)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.environments.GET(
        req("/api/environments", { cookie, headers: { "x-correlation-id": "  " } }),
      );
      expect(r.headers.get("x-correlation-id")).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  describe("ambientes (T034, FR-002)", () => {
    it("leitor lista, mas não cria — e a negativa fica auditada", async () => {
      const cookie = await abrirSessao(leitorId, envA);
      expect((await rotas.environments.GET(req("/api/environments", { cookie }))).status).toBe(200);

      const r = await rotas.environments.POST(
        req("/api/environments", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "novo", slug: "novo" }),
        }),
      );
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "acesso_negado" });

      const [ev] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
        select params_masked from audit_log where action = 'authz.denied'
         order by occurred_at desc limit 1`;
      expect(ev!.params_masked).toMatchObject({ action_attempted: "environment.create" });
    });

    it("admin cria ambiente; corpo inválido é 400 sanitizado", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const ok = await rotas.environments.POST(
        req("/api/environments", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "homologação", slug: "homolog", kind: "homologacao" }),
        }),
      );
      expect(ok.status).toBe(201);

      const ruim = await rotas.environments.POST(
        req("/api/environments", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "x", slug: "SLUG_INVÁLIDO" }),
        }),
      );
      expect(ruim.status).toBe(400);
      expect(await ruim.json()).toEqual({ error: "requisicao_malformada" });
    });

    it("slug repetido é 409 sem ecoar o valor recebido", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.environments.POST(
        req("/api/environments", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "outro prod", slug: "prod" }),
        }),
      );
      expect(r.status).toBe(409);
      expect(await r.text()).not.toContain("prod");
    });

    it("arquivar ambiente que não é o ativo é recusado (FR-050, SR-001)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.environments.PATCH(
        req("/api/environments", { method: "PATCH", cookie, body: JSON.stringify({ id: envB }) }),
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "fora_do_ambiente_ativo" });
    });

    it("arquivar ambiente com credencial ativa é recusado, listando o que impede (FR-050)", async () => {
      const cookie = await abrirSessao(adminId, envB);
      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envB}, true)`;
        await t`
          insert into credential (org_id, environment_id, alias, auth_method, owner_user_id,
                                  vault_path, vault_version)
          values (${org}, ${envB}, 'borda', 'ssh_password', ${adminId}, 'kv/borda', 1)`;
      });

      const r = await rotas.environments.PATCH(
        req("/api/environments", { method: "PATCH", cookie, body: JSON.stringify({ id: envB }) }),
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toMatchObject({
        error: "bloqueado_por_dependencia",
        blockers: ["credencial ativa 'borda' ainda vinculada a este ambiente"],
      });

      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envB}, true)`;
        await t`delete from credential where alias = 'borda'`;
      });
    });

    it("arquivar o último ambiente ativo é recusado (FR-002)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      await h.admin`update environment set status='arquivado' where org_id=${org} and id <> ${envA}`;
      const r = await rotas.environments.PATCH(
        req("/api/environments", { method: "PATCH", cookie, body: JSON.stringify({ id: envA }) }),
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "ultimo_ambiente_ativo" });
      await h.admin`update environment set status='ativo' where org_id=${org}`;
    });

    it("arquiva quando nada depende, e o registro fica na trilha", async () => {
      const cookie = await abrirSessao(adminId, envB);
      const r = await rotas.environments.PATCH(
        req("/api/environments", { method: "PATCH", cookie, body: JSON.stringify({ id: envB }) }),
      );
      expect(r.status).toBe(204);
      const [ev] = await h.admin<{ target_id: string }[]>`
        select target_id from audit_log where action = 'environment.archive'
         order by occurred_at desc limit 1`;
      expect(ev!.target_id).toBe(envB);
      await h.admin`update environment set status='ativo' where id = ${envB}`;
    });
  });

  describe("unidades operacionais (T035, FR-003)", () => {
    it("cria, lista e arquiva preservando os ativos", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const criada = await rotas.units.POST(
        req("/api/operational-units", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "Sul" }),
        }),
      );
      expect(criada.status).toBe(201);
      const { id } = (await criada.json()) as { id: string };

      const lista = await rotas.units.GET(req("/api/operational-units", { cookie }));
      expect((await lista.json()) as { units: { name: string }[] }).toMatchObject({
        units: [{ name: "Sul" }],
      });

      // Um ativo associado à unidade sobrevive ao arquivamento, sem unidade.
      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envA}, true)`;
        await t`
          insert into credential (org_id, environment_id, operational_unit_id, alias,
                                  auth_method, owner_user_id, vault_path, vault_version)
          values (${org}, ${envA}, ${id}, 'ativo-da-unidade', 'ssh_password', ${adminId}, 'kv/u', 1)`;
      });

      const arquivada = await rotas.units.PATCH(
        req("/api/operational-units", {
          method: "PATCH",
          cookie,
          body: JSON.stringify({ id }),
        }),
      );
      expect(arquivada.status).toBe(200);
      expect(await arquivada.json()).toMatchObject({ assets_unlinked: 1 });

      const [cred] = await h.admin<{ operational_unit_id: string | null }[]>`
        select operational_unit_id from credential where alias = 'ativo-da-unidade'`;
      expect(cred!.operational_unit_id).toBeNull();
      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envA}, true)`;
        await t`delete from credential where alias = 'ativo-da-unidade'`;
      });
    });

    it("nome inválido é 400", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.units.POST(
        req("/api/operational-units", { method: "POST", cookie, body: JSON.stringify({ name: "" }) }),
      );
      expect(r.status).toBe(400);
    });

    it("corpo que não é JSON é 400, não 500", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.units.POST(
        req("/api/operational-units", { method: "POST", cookie, body: "isto-não-é-json" }),
      );
      expect(r.status).toBe(400);
    });
  });

  describe("usuários e perfis (T036, FR-008, FR-011)", () => {
    it("cria usuário com perfil e nunca devolve o segredo (SR-012)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.users.POST(
        req("/api/users", {
          method: "POST",
          cookie,
          body: JSON.stringify({
            login: "Novo@Rotas.Test",
            password: "senha-longa-de-teste",
            role: "engenheiro",
          }),
        }),
      );
      expect(r.status).toBe(201);
      const corpo = await r.text();
      expect(corpo).not.toContain("senha-longa-de-teste");
      expect(corpo).not.toContain("argon2");

      const [u] = await h.admin<{ login: string }[]>`
        select login from app_user where login = 'novo@rotas.test'`;
      expect(u!.login).toBe("novo@rotas.test"); // normalizado
    });

    it("segredo curto é recusado sem vazar o valor (FR-005)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.users.POST(
        req("/api/users", {
          method: "POST",
          cookie,
          body: JSON.stringify({ login: "curto@rotas.test", password: "curta", role: "leitor" }),
        }),
      );
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "segredo_fraco" });
    });

    it("listagem traz perfis sem qualquer campo de segredo", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.users.GET(req("/api/users", { cookie }));
      expect(r.status).toBe(200);
      const texto = await r.text();
      expect(texto).toContain("admin@rotas.test");
      expect(texto).not.toMatch(/password|hash/i);
    });

    it("leitor não lista usuários (matriz nega por padrão)", async () => {
      const cookie = await abrirSessao(leitorId, envA);
      expect((await rotas.users.GET(req("/api/users", { cookie }))).status).toBe(403);
    });

    it("atribuir perfil em ambiente diferente do ativo é recusado (SR-001)", async () => {
      // A RLS escopa user_membership pelo par; a rota recusa antes de tentar,
      // em vez de deixar o WITH CHECK virar 500 opaco.
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.membership.PUT(
        req(`/api/users/${leitorId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envB, role: "analista_noc" }),
        }),
        { params: Promise.resolve({ id: leitorId }) },
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "fora_do_ambiente_ativo" });
    });

    it("atribui perfil no ambiente ativo (FR-008)", async () => {
      const cookie = await abrirSessao(adminId, envB);
      const r = await rotas.membership.PUT(
        req(`/api/users/${leitorId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envB, role: "analista_noc" }),
        }),
        { params: Promise.resolve({ id: leitorId }) },
      );
      expect(r.status).toBe(204);
      const [m] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envB}, true)`;
        return t<{ role: string }[]>`
          select role from user_membership
           where user_id = ${leitorId} and environment_id = ${envB}`;
      });
      expect(m!.role).toBe("analista_noc");
    });

    it("rebaixar o último administrador de um par é recusado (FR-011)", async () => {
      const cookie = await abrirSessao(adminId, envB);
      // admin é o ÚNICO admin_plataforma em envB.
      const r = await rotas.membership.PUT(
        req(`/api/users/${adminId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envB, role: "leitor" }),
        }),
        { params: Promise.resolve({ id: adminId }) },
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "ultimo_administrador" });
    });

    it("remover o último administrador também é recusado (FR-011)", async () => {
      const cookie = await abrirSessao(adminId, envB);
      const r = await rotas.membership.PUT(
        req(`/api/users/${adminId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envB, role: null }),
        }),
        { params: Promise.resolve({ id: adminId }) },
      );
      expect(r.status).toBe(409);
    });

    it("remover perfil de quem não é administrador passa e fica auditado", async () => {
      const cookie = await abrirSessao(adminId, envB);
      const r = await rotas.membership.PUT(
        req(`/api/users/${leitorId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envB, role: null }),
        }),
        { params: Promise.resolve({ id: leitorId }) },
      );
      expect(r.status).toBe(204);
      const [ev] = await h.admin<{ action: string }[]>`
        select action from audit_log where action = 'membership.revoke'
         order by occurred_at desc limit 1`;
      expect(ev!.action).toBe("membership.revoke");
    });
  });

  describe("logout (FR-006, FR-007)", () => {
    it("revoga a sessão, audita e limpa o cookie", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const id = cookie.split("=")[1]!;
      const r = await rotas.logout.POST(req("/api/auth/logout", { method: "POST", cookie }));
      expect(r.status).toBe(204);
      // maxAge=0 é como o cookie morre no navegador; sem isso a sessão sai do
      // banco mas o cliente segue mandando um identificador já revogado.
      expect(r.headers.get("set-cookie")).toMatch(/netops_session=;/);

      const [s] = await h.admin<{ revoked_at: Date | null }[]>`
        select revoked_at from session where id = ${id}`;
      expect(s!.revoked_at).not.toBeNull();

      const [ev] = await h.admin<{ action: string }[]>`
        select action from audit_log where action = 'auth.logout'
         order by occurred_at desc limit 1`;
      expect(ev!.action).toBe("auth.logout");
    });

    it("sair sem sessão válida também responde 204 — nunca é oráculo", async () => {
      expect((await rotas.logout.POST(req("/api/auth/logout", { method: "POST" }))).status).toBe(
        204,
      );
      const r = await rotas.logout.POST(
        req("/api/auth/logout", {
          method: "POST",
          cookie: "netops_session=00000000-0000-0000-0000-000000000000",
        }),
      );
      expect(r.status).toBe(204);
    });
  });
});
