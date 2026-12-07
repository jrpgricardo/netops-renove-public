import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { resetLimits } from "../../lib/auth/origin.js";

/**
 * Login e troca de escopo (T030/T031 + Inc 4.1 W2/W3 · D1/D2/P0).
 *
 * Credencial inválida permanece indistinguível (SR-010).
 * Zero pares → sessão válida sem escopo (D2), não 401.
 * API → 204; navegador → 303+Location.
 */
describe("rotas de autenticação", () => {
  let h: Harness;
  let org: string, envA: string, envB: string;
  let userId: string, semParId: string, unicoId: string;
  let rotas: {
    login: typeof import("../../app/api/auth/login/route.js");
    scope: typeof import("../../app/api/session/scope/route.js");
  };

  const SEGREDO = "senha-longa-de-teste";

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.headers ?? {}),
      },
    });

  const login = (body: unknown, headers?: Record<string, string>) =>
    rotas.login.POST(
      req("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
        headers: headers ?? {},
      }),
    );

  const cookieDe = (r: Response): string => {
    const set = r.headers.get("set-cookie") ?? "";
    return set.split(";")[0] ?? "";
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('auth','auth') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");

    const hash = await hashPassword(SEGREDO);
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('op@auth.test', ${hash}) returning id`;
    userId = u!.id;
    const [sp] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('sempar@auth.test', ${hash}) returning id`;
    semParId = sp!.id;
    const [uc] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('unico@auth.test', ${hash}) returning id`;
    unicoId = uc!.id;

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${envA}, ${userId}, 'engenheiro'),
        (${org}, ${envB}, ${userId}, 'leitor'),
        (${org}, ${envA}, ${unicoId}, 'engenheiro')`;

    rotas = {
      login: await import("../../app/api/auth/login/route.js"),
      scope: await import("../../app/api/session/scope/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("API com N>1 pares: 204, sessão sem escopo ativo (D1/B-005)", async () => {
    resetLimits();
    const r = await login({ login: "op@auth.test", password: SEGREDO });
    expect(r.status).toBe(204);
    expect(await r.text()).toBe("");
    expect(r.headers.get("location")).toBeNull();
    const set = r.headers.get("set-cookie") ?? "";
    expect(set).toMatch(/netops_session=/);
    expect(set).toMatch(/HttpOnly/i);

    const [s] = await h.admin<{ user_id: string; active_env_id: string | null }[]>`
      select user_id, active_env_id from session where user_id = ${userId}
       order by created_at desc limit 1`;
    expect(s!.user_id).toBe(userId);
    expect(s!.active_env_id).toBeNull();
  });

  it("API com 1 par: 204 e sessão já no único escopo", async () => {
    resetLimits();
    const r = await login({ login: "unico@auth.test", password: SEGREDO });
    expect(r.status).toBe(204);
    const [s] = await h.admin<{ active_env_id: string | null }[]>`
      select active_env_id from session where user_id = ${unicoId}
       order by created_at desc limit 1`;
    expect(s!.active_env_id).toBe(envA);
  });

  it("navegador: 303 + Location (D1)", async () => {
    resetLimits();
    const r = await login(
      { login: "unico@auth.test", password: SEGREDO },
      { "X-NetOps-Client": "browser", Accept: "text/html" },
    );
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/painel");
    expect(r.headers.get("set-cookie") ?? "").toMatch(/netops_session=/);
  });

  it("navegador N>1: Location /escopo", async () => {
    resetLimits();
    const r = await login(
      { login: "op@auth.test", password: SEGREDO },
      { "X-NetOps-Client": "browser" },
    );
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/escopo");
  });

  it("login inexistente e segredo errado são indistinguíveis (SR-010)", async () => {
    resetLimits();
    const inexistente = await login({ login: "ninguem@auth.test", password: SEGREDO });
    resetLimits();
    const errado = await login({ login: "op@auth.test", password: "outra-senha-longa" });

    expect(inexistente.status).toBe(401);
    expect(errado.status).toBe(401);
    expect(await inexistente.json()).toEqual({ error: "credenciais_invalidas" });
    expect(await errado.json()).toEqual({ error: "credenciais_invalidas" });
  });

  it("B-003 · login sem org verificável grava escopo de sistema e não vaza ao tenant", async () => {
    resetLimits();
    await login({ login: "ninguem-b003@auth.test", password: SEGREDO });

    const [sistema] = await h.admin<{
      org_id: string | null;
      environment_id: string | null;
      outcome: string;
      params_masked: Record<string, unknown>;
    }[]>`
      select org_id, environment_id, outcome, params_masked
        from audit_log
       where action = 'auth.login'
         and org_id is null
         and params_masked->>'login_attempted' = 'ninguem-b003@auth.test'
       order by occurred_at desc limit 1`;
    expect(sistema).toBeTruthy();
    expect(sistema!.org_id).toBeNull();
    expect(sistema!.environment_id).toBeNull();
    expect(sistema!.outcome).toBe("falha");

    const sobTenant = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${envA}, true)`;
      return tx<{ id: string }[]>`
        select id::text from audit_log
         where action = 'auth.login'
           and params_masked->>'login_attempted' = 'ninguem-b003@auth.test'`;
    });
    expect(sobTenant).toHaveLength(0);
  });

  it("usuário sem par: sessão válida sem escopo (D2), não 401 de credencial", async () => {
    resetLimits();
    const r = await login({ login: "sempar@auth.test", password: SEGREDO });
    expect(r.status).toBe(204);
    expect(r.headers.get("set-cookie") ?? "").toMatch(/netops_session=/);
    const [s] = await h.admin<{ active_org_id: string | null; active_env_id: string | null }[]>`
      select active_org_id, active_env_id from session where user_id = ${semParId}
       order by created_at desc limit 1`;
    expect(s!.active_org_id).toBeNull();
    expect(s!.active_env_id).toBeNull();

    resetLimits();
    const nav = await login(
      { login: "sempar@auth.test", password: SEGREDO },
      { "X-NetOps-Client": "browser" },
    );
    expect(nav.status).toBe(303);
    expect(nav.headers.get("location")).toBe("/sem-escopo");
  });

  it("corpo que não é JSON não vira 500 nem revela o parser", async () => {
    resetLimits();
    const r = await rotas.login.POST(
      req("/api/auth/login", { method: "POST", body: "{{{" }),
    );
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "credenciais_invalidas" });
  });

  it("excesso de tentativas por origem é barrado antes de tocar o banco (SR-010)", async () => {
    resetLimits();
    let ultima: Response | undefined;
    for (let i = 0; i < 60; i++) {
      ultima = await rotas.login.POST(
        req("/api/auth/login", {
          method: "POST",
          headers: { "x-forwarded-for": "203.0.113.9" },
          body: JSON.stringify({ login: "ninguem@auth.test", password: "errada-mas-longa" }),
        }),
      );
      if (ultima.status === 429) break;
    }
    expect(ultima!.status).toBe(429);
    expect(ultima!.headers.get("retry-after")).toBe("60");
    resetLimits();
  });

  describe("seletor de escopo (FR-003, FR-006, SR-013)", () => {
    it("lista apenas os pares do próprio usuário", async () => {
      resetLimits();
      const cookie = cookieDe(await login({ login: "op@auth.test", password: SEGREDO }));
      const r = await rotas.scope.GET(req("/api/session/scope", { cookie }));
      expect(r.status).toBe(200);
      const { scopes } = (await r.json()) as {
        scopes: { org_id: string; environment_id: string; role: string; org_name?: string }[];
      };
      expect(scopes).toHaveLength(2);
      expect(scopes.map((s) => s.role).sort()).toEqual(["engenheiro", "leitor"]);
      expect(scopes.every((s) => typeof s.org_name === "string")).toBe(true);
    });

    it("sem sessão válida: 401", async () => {
      const r = await rotas.scope.GET(req("/api/session/scope"));
      expect(r.status).toBe(401);
    });

    it("GET scope sem par não vaza outras orgs", async () => {
      resetLimits();
      const cookie = cookieDe(await login({ login: "sempar@auth.test", password: SEGREDO }));
      const r = await rotas.scope.GET(req("/api/session/scope", { cookie }));
      expect(r.status).toBe(200);
      const body = (await r.json()) as { scopes: unknown[] };
      expect(body.scopes).toEqual([]);
      expect(JSON.stringify(body)).not.toMatch(/alheia|auth/i);
    });

    it("trocar de escopo emite sessão nova e revoga a anterior (SR-013)", async () => {
      resetLimits();
      const antigo = cookieDe(await login({ login: "op@auth.test", password: SEGREDO }));
      const idAntigo = antigo.split("=")[1]!;

      const r = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          cookie: antigo,
          body: JSON.stringify({ org_id: org, environment_id: envB }),
        }),
      );
      expect(r.status).toBe(200);
      const novo = cookieDe(r).split("=")[1]!;
      expect(novo).not.toBe(idAntigo);

      const [velha] = await h.admin<{ revoked_at: Date | null }[]>`
        select revoked_at from session where id = ${idAntigo}`;
      expect(velha!.revoked_at).not.toBeNull();

      const [nova] = await h.admin<{ active_env_id: string }[]>`
        select active_env_id from session where id = ${novo}`;
      expect(nova!.active_env_id).toBe(envB);

      const [ev] = await h.admin<{ action: string }[]>`
        select action from audit_log where action = 'session.switch_scope'
         order by occurred_at desc limit 1`;
      expect(ev!.action).toBe("session.switch_scope");
    });

    it("par sem vínculo é 403, sem revelar se ele existe (FR-002)", async () => {
      resetLimits();
      const cookie = cookieDe(await login({ login: "op@auth.test", password: SEGREDO }));
      const [outra] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values ('alheia','alheia') returning id`;
      const [alheio] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${outra!.id},'alheio','alheio') returning id`;

      const existente = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          cookie,
          body: JSON.stringify({ org_id: outra!.id, environment_id: alheio!.id }),
        }),
      );
      const inventado = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          cookie,
          body: JSON.stringify({
            org_id: "00000000-0000-0000-0000-000000000000",
            environment_id: "00000000-0000-0000-0000-000000000001",
          }),
        }),
      );
      expect(existente.status).toBe(403);
      expect(inventado.status).toBe(403);
      expect(await existente.json()).toEqual(await inventado.json());
    });

    it("corpo malformado na troca é 400", async () => {
      resetLimits();
      const cookie = cookieDe(await login({ login: "op@auth.test", password: SEGREDO }));
      const r = await rotas.scope.PUT(
        req("/api/session/scope", { method: "PUT", cookie, body: "nada-disso" }),
      );
      expect(r.status).toBe(400);
    });

    it("sessão além do teto absoluto não troca nem lista, e não emite cookie", async () => {
      resetLimits();
      const { ABSOLUTE_HOURS } = await import("../../lib/auth/session.js");
      const cookie = cookieDe(await login({ login: "op@auth.test", password: SEGREDO }));
      const id = cookie.split("=")[1]!;
      await h.admin`
        update session
           set created_at = now() - make_interval(hours => ${(ABSOLUTE_HOURS + 1)}),
               expires_at = now() + interval '20 minutes'
         where id = ${id}`;

      const put = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          cookie,
          body: JSON.stringify({ org_id: org, environment_id: envA }),
        }),
      );
      expect(put.status).toBe(401);
      expect(await put.json()).toEqual({ error: "autenticacao_necessaria" });
      expect(put.headers.get("set-cookie")).toBeNull();

      const [ainda] = await h.admin<{ revoked_at: Date | null }[]>`
        select revoked_at from session where id = ${id}`;
      expect(ainda!.revoked_at).toBeNull();

      const lista = await rotas.scope.GET(req("/api/session/scope", { cookie }));
      expect(lista.status).toBe(401);
      expect(await lista.json()).toEqual({ error: "autenticacao_necessaria" });
    });

    it("trocar sem sessão é 401", async () => {
      const r = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          body: JSON.stringify({ org_id: org, environment_id: envA }),
        }),
      );
      expect(r.status).toBe(401);
    });
  });
});
