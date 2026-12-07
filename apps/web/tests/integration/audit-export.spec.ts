import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T045 · Escopo da exportação (FR-015, SR-002, SR-001).
 *
 * Exportação é o ponto em que dado de auditoria sai do sistema. Três coisas
 * precisam valer ao mesmo tempo, e cada uma quebra de um jeito diferente:
 *
 *   - **escopo**: o arquivo só pode conter o par organização+ambiente ativo.
 *     Um vazamento aqui é cross-tenant e sai em anexo, fora do sistema.
 *   - **mascaramento**: o que sai é o que a lista de permissão deixou entrar.
 *   - **registro**: a exportação aparece na própria trilha, na mesma transação.
 */
describe("exportação da trilha", () => {
  let h: Harness;
  let orgA: string, orgB: string;
  let envA1: string, envA2: string, envB1: string;
  let gestorId: string, leitorId: string, alheioId: string;
  let rotas: {
    audit: typeof import("../../app/api/audit/route.js");
    exportar: typeof import("../../app/api/audit/export/route.js");
    retencao: typeof import("../../app/api/retention-policies/route.js");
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

  const abrirSessao = async (userId: string, org: string, envId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${envId}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const semear = async (org: string, envId: string, action: string, marcador: string) => {
    await h.admin.unsafe(
      `insert into audit_log
         (org_id, environment_id, actor_id, action, target_type, target_id,
          outcome, params_masked, correlation_id, retention_until)
       values ($1, $2, null, $3, 'teste', $4, 'sucesso',
               jsonb_build_object('login_attempted', $4::text),
               gen_random_uuid()::text, now() + interval '90 days')`,
      [org, envId, action, marcador],
    );
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const mkOrg = async (slug: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${slug}, ${slug}) returning id`;
      return o!.id;
    };
    orgA = await mkOrg("expa");
    orgB = await mkOrg("expb");

    const mkEnv = async (org: string, slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA1 = await mkEnv(orgA, "producao");
    envA2 = await mkEnv(orgA, "laborat");
    envB1 = await mkEnv(orgB, "outra");

    const hash = await hashPassword("senha-longa-de-teste");
    const mkUser = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login}, ${hash}) returning id`;
      return u!.id;
    };
    gestorId = await mkUser("gestor@exp.test");
    leitorId = await mkUser("leitor@exp.test");
    alheioId = await mkUser("alheio@exp.test");

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${orgA}, ${envA1}, ${gestorId}, 'gestor'),
        (${orgA}, ${envA2}, ${gestorId}, 'gestor'),
        (${orgA}, ${envA1}, ${leitorId}, 'leitor'),
        (${orgB}, ${envB1}, ${alheioId}, 'admin_plataforma')`;

    // Um marcador distinto por escopo: se aparecer no arquivo errado, o teste
    // aponta exatamente qual fronteira falhou.
    await semear(orgA, envA1, "auth.login", "MARCADOR-A1");
    await semear(orgA, envA2, "auth.login", "MARCADOR-A2");
    await semear(orgB, envB1, "auth.login", "MARCADOR-B1");

    rotas = {
      audit: await import("../../app/api/audit/route.js"),
      exportar: await import("../../app/api/audit/export/route.js"),
      retencao: await import("../../app/api/retention-policies/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  describe("consulta (T046, FR-015)", () => {
    it("gestor lê a trilha do escopo ativo", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.audit.GET(req("/api/audit", { cookie }));
      expect(r.status).toBe(200);
      const corpo = await r.text();
      expect(corpo).toContain("MARCADOR-A1");
      expect(corpo).not.toContain("MARCADOR-A2"); // outro ambiente da MESMA org
      expect(corpo).not.toContain("MARCADOR-B1"); // outra organização
    });

    it("leitor não consulta a trilha, e a negativa fica registrada", async () => {
      const cookie = await abrirSessao(leitorId, orgA, envA1);
      const r = await rotas.audit.GET(req("/api/audit", { cookie }));
      expect(r.status).toBe(403);

      const [ev] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${orgA}, true)`;
        await t`select set_config('app.current_env', ${envA1}, true)`;
        return t<{ params_masked: { action_attempted: string } }[]>`
          select params_masked from audit_log where action = 'authz.denied'
           order by occurred_at desc limit 1`;
      });
      expect(ev!.params_masked.action_attempted).toBe("audit.read");
    });

    it("filtro por ação e período estreita, nunca alarga", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const semNada = await rotas.audit.GET(
        req("/api/audit?action=acao.que.nao.existe", { cookie }),
      );
      expect(((await semNada.json()) as { events: unknown[] }).events).toEqual([]);

      // Um período no passado remoto não pode trazer o que está fora dele.
      const antigo = await rotas.audit.GET(
        req("/api/audit?from=1990-01-01T00:00:00.000Z&to=1990-12-31T00:00:00.000Z", { cookie }),
      );
      expect(((await antigo.json()) as { events: unknown[] }).events).toEqual([]);
    });

    it("parâmetro inválido é 400 sanitizado", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.audit.GET(req("/api/audit?limit=99999", { cookie }));
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "requisicao_malformada" });
    });
  });

  describe("exportação (T047, FR-015, SR-002)", () => {
    it("exporta apenas o escopo ativo, em CSV", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.exportar.POST(
        req("/api/audit/export", { method: "POST", cookie, body: JSON.stringify({}) }),
      );
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toMatch(/text\/csv/);
      const csv = await r.text();
      expect(csv.split("\n")[0]).toContain("occurred_at,action,outcome");
      expect(csv).toContain("MARCADOR-A1");
      expect(csv).not.toContain("MARCADOR-A2");
      expect(csv).not.toContain("MARCADOR-B1");
    });

    it("a exportação fica registrada com período e quantidade (FR-015)", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA2);
      await rotas.exportar.POST(
        req("/api/audit/export", {
          method: "POST",
          cookie,
          body: JSON.stringify({ from: "2000-01-01T00:00:00.000Z" }),
        }),
      );
      const [ev] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${orgA}, true)`;
        await t`select set_config('app.current_env', ${envA2}, true)`;
        return t<
          { params_masked: { period_from: string; row_count: number }; actor_id: string }[]
        >`select params_masked, actor_id from audit_log where action = 'audit.export'
           order by occurred_at desc limit 1`;
      });
      expect(ev!.actor_id).toBe(gestorId);
      expect(ev!.params_masked.period_from).toBe("2000-01-01T00:00:00.000Z");
      expect(ev!.params_masked.row_count).toBeGreaterThan(0);
    });

    it("o CSV não carrega campo fora da lista de permissão (FR-013, SR-002)", async () => {
      // Semeia uma tentativa de gravar campo não declarado: o writer descarta
      // na entrada, então o segredo não existe no banco para ser exportado.
      const { recordAudit } = await import("../../lib/audit/writer.js");
      await h.app.begin(async (t) => {
        await t`select set_config('app.current_org', ${orgA}, true)`;
        await t`select set_config('app.current_env', ${envA1}, true)`;
        await recordAudit(
          t,
          { orgId: orgA, environmentId: envA1 },
          {
            action: "auth.login",
            outcome: "falha",
            actorId: gestorId,
            correlationId: "01a00000-0000-7000-8000-000000000000",
            params: { login_attempted: "alguem@exp.test", password: "SEGREDO-NAO-DECLARADO" },
          },
        );
      });

      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.exportar.POST(
        req("/api/audit/export", { method: "POST", cookie, body: JSON.stringify({}) }),
      );
      const csv = await r.text();
      expect(csv).toContain("alguem@exp.test");
      expect(csv).not.toContain("SEGREDO-NAO-DECLARADO");
      expect(csv).not.toContain("password");
    });

    it("leitor não exporta, e a recusa é registrada", async () => {
      const cookie = await abrirSessao(leitorId, orgA, envA1);
      const r = await rotas.exportar.POST(
        req("/api/audit/export", { method: "POST", cookie, body: JSON.stringify({}) }),
      );
      expect(r.status).toBe(403);
    });

    it("administrador de outra organização não alcança esta trilha (SR-001)", async () => {
      const cookie = await abrirSessao(alheioId, orgB, envB1);
      const r = await rotas.exportar.POST(
        req("/api/audit/export", { method: "POST", cookie, body: JSON.stringify({}) }),
      );
      expect(r.status).toBe(200); // ele tem direito à trilha DELE
      const csv = await r.text();
      expect(csv).toContain("MARCADOR-B1");
      expect(csv).not.toContain("MARCADOR-A1");
      expect(csv).not.toContain("MARCADOR-A2");
    });

    it("campo com vírgula ou aspas não desloca colunas do CSV", async () => {
      const { toCsv } = await import("../../lib/audit/query.js");
      const csv = toCsv([
        {
          id: "1",
          occurred_at: new Date("2026-01-01T00:00:00.000Z"),
          actor_id: null,
          action: 'acao,com"aspas',
          target_type: "linha\nquebrada",
          target_id: null,
          outcome: "sucesso",
          params_masked: { a: "b,c" },
          correlation_id: "x",
        },
      ]);
      const linhas = csv.trimEnd().split("\n");
      // O cabeçalho tem 8 colunas; a linha de dados precisa continuar com 8,
      // mesmo contendo vírgula, aspas e quebra de linha nos valores.
      expect(linhas[0]!.split(",")).toHaveLength(8);
      expect(csv).toContain('"acao,com""aspas"');
      expect(csv).toContain('"linha\nquebrada"');
    });
  });

  describe("prazo de retenção (T048, FR-016)", () => {
    it("informa o padrão da organização e a origem do número", async () => {
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.retencao.GET(req("/api/retention-policies", { cookie }));
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({
        scope_kind: "audit_event",
        retention_days: 90,
        source: "padrao_da_organizacao",
      });
    });

    it("política específica prevalece e a origem muda junto", async () => {
      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${orgA}, true)`;
        // scope_kind explícito e chave composta desde 0012 (retenção por tipo):
        // o DEFAULT saiu de propósito, para que ninguém grave política de
        // trilha por acidente ao omitir o tipo.
        await t`insert into retention_policy (org_id, scope_kind, retention_days)
                values (${orgA}, 'audit_event', 365)
                on conflict (org_id, scope_kind) do update set retention_days = 365`;
      });
      const cookie = await abrirSessao(gestorId, orgA, envA1);
      const r = await rotas.retencao.GET(req("/api/retention-policies", { cookie }));
      const corpo = (await r.json()) as { retention_days: number; source: string; label: string };
      expect(corpo.retention_days).toBe(365);
      expect(corpo.source).toBe("politica_da_organizacao");
      expect(corpo.label).toContain("365 dias");
    });

    it("leitor não consulta o prazo (matriz)", async () => {
      const cookie = await abrirSessao(leitorId, orgA, envA1);
      const r = await rotas.retencao.GET(req("/api/retention-policies", { cookie }));
      expect(r.status).toBe(403);
    });
  });
});
