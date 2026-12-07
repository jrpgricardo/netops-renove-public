import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T163 · Escrita da política por tipo, pela ROTA (FR-017, SR-009).
 *
 * A rota é chamada como o Next a chama: `Request` de verdade, cookie de
 * verdade, resposta de verdade. Testar o módulo e confiar que a rota o chama
 * certo deixaria de fora a fiação — que é onde uma autorização esquecida vive.
 */
describe("PUT /api/retention-policies por tipo de dado", () => {
  let h: Harness;
  let org: string, env: string;
  let adminId: string, leitorId: string;
  let rota: typeof import("../../app/api/retention-policies/route.js");

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
    });

  const definir = async (cookie: string, corpo: unknown) =>
    rota.PUT(req("/api/retention-policies", { method: "PUT", cookie, body: JSON.stringify(corpo) }));

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug, retention_days)
      values ('retencao', 'retencao', 90) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const mkUser = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      return u!.id;
    };
    adminId = await mkUser("admin@retencao.test");
    leitorId = await mkUser("leitor@retencao.test");
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${env}, ${adminId}, 'admin_plataforma'),
        (${org}, ${env}, ${leitorId}, 'leitor')`;

    rota = await import("../../app/api/retention-policies/route.js");
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("sem sessão: 401", async () => {
    const r = await rota.PUT(req("/api/retention-policies", {
      method: "PUT", body: JSON.stringify({ retentionDays: 120 }),
    }));
    expect(r.status).toBe(401);
  });

  it("leitor não escreve política: negado por `retention.update`", async () => {
    const r = await definir(await abrirSessao(leitorId), { retentionDays: 120 });
    expect(r.status).toBe(403);
  });

  it("administrador amplia o prazo de um tipo", async () => {
    const r = await definir(await abrirSessao(adminId), {
      retentionDays: 365, scopeKind: "session",
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      scope_kind: "session", retention_days: 365, applied: true,
    });
  });

  it("pedido MENOR não encurta, e a resposta diz o que ficou valendo", async () => {
    const r = await definir(await abrirSessao(adminId), {
      retentionDays: 7, scopeKind: "session",
    });
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { applied: boolean; retention_days: number; label: string };
    // Não é erro do chamador: é pedido legítimo que a regra recusa. A resposta
    // explica em vez de só falhar.
    expect(corpo.applied).toBe(false);
    expect(corpo.retention_days).toBe(365);
    expect(corpo.label).toMatch(/mais longo/);
  });

  it("a tentativa de encurtar É AUDITADA, mesmo sem gravar", async () => {
    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'org.update' and params_masked->>'to' = '7'`;
    // Um caminho silencioso convidaria a repetir a tentativa.
    expect(linha!.params_masked.from).toBe(365);
    expect(linha!.params_masked.scope_kind).toBe("session");
  });

  it("`execution_record` é recusado com código próprio, não como malformado", async () => {
    const r = await definir(await abrirSessao(adminId), {
      retentionDays: 30, scopeKind: "execution_record",
    });
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({ error: "tipo_de_retencao_invalido" });
  });

  it("sem `scopeKind`, o padrão continua sendo a trilha", async () => {
    const r = await definir(await abrirSessao(adminId), { retentionDays: 200 });
    expect(await r.json()).toMatchObject({ scope_kind: "audit_event" });
  });

  it("a leitura aceita `scope_kind` e devolve o prazo daquele tipo", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await rota.GET(req("/api/retention-policies?scope_kind=session", { cookie }));
    expect(await r.json()).toMatchObject({ scope_kind: "session", retention_days: 365 });
  });

  it("a leitura sem parâmetro continua respondendo pela trilha (cliente do 1A.1)", async () => {
    const r = await rota.GET(req("/api/retention-policies", { cookie: await abrirSessao(adminId) }));
    expect(await r.json()).toMatchObject({ scope_kind: "audit_event", retention_days: 200 });
  });

  it("a leitura de tipo inaceitável é recusada com o mesmo código", async () => {
    const r = await rota.GET(
      req("/api/retention-policies?scope_kind=execution_record", { cookie: await abrirSessao(adminId) }),
    );
    expect(r.status).toBe(422);
  });
});
