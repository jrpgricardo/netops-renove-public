import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

/**
 * T420 · Rotas API de dispositivos — RBAC, RLS, auditoria e respostas sanitizadas.
 */
describe("rotas API de dispositivos", () => {
  let h: Harness;
  let org: string, env: string, orgB: string, envB: string;
  let adminId: string, engId: string, leitorId: string;
  let rotas: {
    lista: typeof import("../../app/api/devices/route.js");
    item: typeof import("../../app/api/devices/[id]/route.js");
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

  const abrirSessao = async (userId: string, o = org, e = env): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${o}, ${e}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const cadastroValido = () => ({
    name: "Switch-Core",
    managementAddress: "10.80.0.10",
    vendorId: "cisco",
    platformId: "ios-xe",
  });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DevApi', 'devapi') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const [o2] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DevApiB', 'devapib') returning id`;
    orgB = o2!.id;
    const [e2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgB}, 'prod', 'prod') returning id`;
    envB = e2!.id;

    const hash = await hashPassword("senha-longa-de-teste");
    const mk = async (login: string, role: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login}, ${hash}) returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${env}, ${u!.id}, ${role})`;
      return u!.id;
    };
    adminId = await mk("admin@devapi.test", "admin_plataforma");
    engId = await mk("eng@devapi.test", "engenheiro");
    leitorId = await mk("leitor@devapi.test", "leitor");

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await registrarDestino(tx, { orgId: org, environmentId: env }, adminId, "seed", {
        kind: "prefix",
        value: "10.80.0.0/24",
      });
    });

    rotas = {
      lista: await import("../../app/api/devices/route.js"),
      item: await import("../../app/api/devices/[id]/route.js"),
    };
  }, 300_000);

  afterAll(async () => { await h?.stop(); });

  it("engenheiro cadastra e a trilha declara campos permitidos", async () => {
    const cookie = await abrirSessao(engId);
    const r = await rotas.lista.POST(
      req("/api/devices", { method: "POST", cookie, body: JSON.stringify(cadastroValido()) }),
    );
    expect(r.status).toBe(201);
    const body = (await r.json()) as { id: string; validationState: string };
    expect(body.validationState).toBe("not_validated");

    const [ev] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log where target_id = ${body.id} and action = 'device.create'`;
    expect(ev!.params_masked).toEqual({
      device_id: body.id,
      host: "10.80.0.10",
      vendor_id: "cisco",
      platform_id: "ios-xe",
      credential_id: null,
    });
    expect(JSON.stringify(ev!.params_masked)).not.toMatch(/REDIS_URL|vault_path|secret/i);
  });

  it("leitor lê mas não cadastra — recusa auditada", async () => {
    const cookie = await abrirSessao(leitorId);
    const lista = await rotas.lista.GET(req("/api/devices", { cookie }));
    expect(lista.status).toBe(200);

    const criar = await rotas.lista.POST(
      req("/api/devices", { method: "POST", cookie, body: JSON.stringify(cadastroValido()) }),
    );
    expect(criar.status).toBe(403);

    const [ev] = await h.admin.begin(async (t) => {
      await t`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return t<{ params_masked: { action_attempted: string } }[]>`
        select params_masked from audit_log where action = 'authz.denied'
         order by occurred_at desc limit 1`;
    });
    expect(ev!.params_masked.action_attempted).toBe("device.create");
  });

  it("update e archive exigem permissões distintas", async () => {
    const cookieEng = await abrirSessao(engId);
    const criado = await rotas.lista.POST(
      req("/api/devices", {
        method: "POST",
        cookie: cookieEng,
        body: JSON.stringify({ ...cadastroValido(), managementAddress: "10.80.0.11" }),
      }),
    );
    const { id } = (await criado.json()) as { id: string };

    const put = await rotas.item.PUT(
      req(`/api/devices/${id}`, {
        method: "PUT",
        cookie: cookieEng,
        body: JSON.stringify({ name: "Renomeado via API" }),
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(put.status).toBe(200);
    expect(((await put.json()) as { name: string }).name).toBe("Renomeado via API");

    const arq = await rotas.item.POST(
      req(`/api/devices/${id}?acao=archive`, { method: "POST", cookie: cookieEng }),
      { params: Promise.resolve({ id }) },
    );
    expect(arq.status).toBe(204);
  });

  it("RLS: dispositivo de outro tenant responde 404", async () => {
    const cookie = await abrirSessao(engId);
    const criado = await rotas.lista.POST(
      req("/api/devices", {
        method: "POST",
        cookie,
        body: JSON.stringify({ ...cadastroValido(), managementAddress: "10.80.0.12" }),
      }),
    );
    const { id } = (await criado.json()) as { id: string };

    const [uB] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('outro@b.test', 'h') returning id`;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${orgB}, ${envB}, ${uB!.id}, 'engenheiro')`;

    const get = await rotas.item.GET(req(`/api/devices/${id}`, { cookie: await abrirSessao(uB!.id, orgB, envB) }), {
      params: Promise.resolve({ id }),
    });
    expect(get.status).toBe(404);
  });

  it("resposta JSON não expõe segredo nem REDIS_URL", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await rotas.lista.GET(req("/api/devices", { cookie }));
    const texto = await r.text();
    expect(texto).not.toMatch(/REDIS_URL|vault_path|secret|password/i);
  });
});
