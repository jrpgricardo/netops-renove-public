import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { segredoSintetico } from "../support/secrets.js";

/**
 * Fase 7 · Convergência (T068–T071).
 *
 * As lacunas que este arquivo fecha não eram de planejamento: o gate de
 * rastreabilidade passava, porque toda tarefa citava requisito e todo requisito
 * tinha tarefa. O que faltava era CÓDIGO — funções escritas e testadas
 * (`guardUserDeactivate`, `revokeAllForUser`) que nenhuma rota chamava, e uma
 * ação na matriz de permissão que nenhum caminho exercia.
 */
const SCRIPT_ORG = join(
  import.meta.dirname,
  "../../../../db/maintenance/administer_organization.sql",
);

describe("convergência do Incremento 1A.1", () => {
  let h: Harness;
  let org: string, envA: string, envB: string;
  let adminId: string, admin2Id: string, comumId: string, donoCredId: string;
  let rotas: {
    deactivate: typeof import("../../app/api/users/[id]/deactivate/route.js");
    retencao: typeof import("../../app/api/retention-policies/route.js");
    environments: typeof import("../../app/api/environments/route.js");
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

  const abrirSessao = async (userId: string, envId = envA): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${envId}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const escopo = <T>(fn: (t: postgres.TransactionSql) => Promise<T>, envId = envA) =>
    h.admin.begin(async (t) => {
      await t`select set_config('app.current_org', ${org}, true)`;
      await t`select set_config('app.current_env', ${envId}, true)`;
      return fn(t);
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('conv','conv') returning id`;
    org = o!.id;
    const mkEnv = async (slug: string) => {
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org}, ${slug}, ${slug})
        returning id`;
      return e!.id;
    };
    envA = await mkEnv("prod");
    envB = await mkEnv("lab");

    const hash = await hashPassword("senha-longa-de-teste");
    const mk = async (login: string, papeis: [string, string][]) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login}, ${hash}) returning id`;
      for (const [env, papel] of papeis) {
        await h.admin`
          insert into user_membership (org_id, environment_id, user_id, role)
          values (${org}, ${env}, ${u!.id}, ${papel})`;
      }
      return u!.id;
    };
    adminId = await mk("admin@conv.test", [
      [envA, "admin_plataforma"],
      [envB, "admin_plataforma"],
    ]);
    admin2Id = await mk("admin2@conv.test", [[envA, "admin_plataforma"]]);
    comumId = await mk("comum@conv.test", [[envA, "engenheiro"]]);
    donoCredId = await mk("dono@conv.test", [[envA, "engenheiro"]]);

    rotas = {
      deactivate: await import("../../app/api/users/[id]/deactivate/route.js"),
      retencao: await import("../../app/api/retention-policies/route.js"),
      environments: await import("../../app/api/environments/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  describe("T068 · desativação de usuário (FR-007, SC-021)", () => {
    const desativar = (cookie: string, id: string) =>
      rotas.deactivate.POST(
        req(`/api/users/${id}/deactivate`, { method: "POST", cookie }),
        { params: Promise.resolve({ id }) },
      );

    it("revoga TODAS as sessões ativas na mesma transação (FR-007)", async () => {
      // Três sessões vivas do alvo, em ambientes diferentes.
      await abrirSessao(comumId, envA);
      await abrirSessao(comumId, envA);
      const [antes] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from session
         where user_id = ${comumId} and revoked_at is null`;
      expect(antes!.n).toBe(2);

      const r = await desativar(await abrirSessao(adminId), comumId);
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ deactivated: true, sessions_revoked: 2 });

      const [depois] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from session
         where user_id = ${comumId} and revoked_at is null`;
      expect(depois!.n).toBe(0);

      const [u] = await h.admin<{ status: string }[]>`
        select status from app_user where id = ${comumId}`;
      expect(u!.status).toBe("desativado");
    });

    it("registra o evento com a contagem de sessões (FR-012)", async () => {
      const [ev] = await escopo(
        (t) => t<{ actor_id: string; params_masked: { sessions_revoked: number } }[]>`
          select actor_id, params_masked from audit_log where action = 'user.deactivate'
           order by occurred_at desc limit 1`,
      );
      expect(ev!.actor_id).toBe(adminId);
      expect(ev!.params_masked.sessions_revoked).toBe(2);
    });

    it("usuário já desativado é recusado, não silenciosamente reprocessado", async () => {
      const r = await desativar(await abrirSessao(adminId), comumId);
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "usuario_ja_desativado" });
    });

    it("responsável por credencial ativa é recusado, listando o que impede (FR-050)", async () => {
      await escopo(
        (t) => t`
          insert into credential (org_id, environment_id, alias, auth_method,
                                  owner_user_id, vault_path, vault_version)
          values (${org}, ${envA}, 'da-conv', 'ssh_password', ${donoCredId},
                  ${"org/" + org + "/env/" + envA + "/credential/da-conv"}, 1)`,
      );

      const r = await desativar(await abrirSessao(adminId), donoCredId);
      expect(r.status).toBe(409);
      expect(await r.json()).toMatchObject({
        error: "bloqueado_por_dependencia",
        blockers: ["usuário ainda responsável pela credencial ativa 'da-conv'"],
      });

      // E nada mudou: recusa não pode deixar rastro de execução parcial.
      const [u] = await h.admin<{ status: string }[]>`
        select status from app_user where id = ${donoCredId}`;
      expect(u!.status).toBe("ativo");
    });

    it("último administrador de QUALQUER par é recusado (FR-011)", async () => {
      // O alvo administra dois pares e, num deles, é o único. A desativação
      // alcança os dois — então a recusa precisa valer mesmo que o executor
      // esteja no OUTRO par, onde nada pareceria errado.
      const [alvo] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values ('unico@conv.test','x')
        returning id`;
      const [envC] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${org},'solo','solo')
        returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role) values
          (${org}, ${envC!.id}, ${alvo!.id}, 'admin_plataforma'),
          (${org}, ${envA},     ${alvo!.id}, 'admin_plataforma'),
          (${org}, ${envC!.id}, ${adminId},  'admin_plataforma')`;

      // Deixamos o alvo sozinho como administrador de envA, enquanto o
      // executor entra por envC. Antes de `admin_scan`, a RLS escondia envA
      // do escopo de envC e a varredura passava batido — este é exatamente o
      // cenário que o defeito produzia.
      await escopo(
        (t) => t`delete from user_membership
                  where user_id = ${admin2Id} and environment_id = ${envA}`,
      );
      await escopo(
        (t) => t`update user_membership set role='gestor'
                  where user_id = ${adminId} and environment_id = ${envA}`,
      );

      try {
        const r = await desativar(await abrirSessao(adminId, envC!.id), alvo!.id);
        expect(r.status).toBe(409);
        expect(await r.json()).toEqual({ error: "ultimo_administrador" });

        // Nada mudou: a recusa vem antes de qualquer escrita.
        const [u] = await h.admin<{ status: string }[]>`
          select status from app_user where id = ${alvo!.id}`;
        expect(u!.status).toBe("ativo");
      } finally {
        await escopo(
          (t) => t`update user_membership set role='admin_plataforma'
                    where user_id = ${adminId} and environment_id = ${envA}`,
        );
      }
    });

    it("desativar a si mesmo é recusado", async () => {
      const r = await desativar(await abrirSessao(adminId), adminId);
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "nao_pode_desativar_a_si_mesmo" });
    });

    it("usuário fora do escopo ativo é indistinguível de inexistente (SR-001)", async () => {
      const [alheio] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values ('alheio@conv.test','x')
        returning id`;
      const inexistente = await desativar(
        await abrirSessao(adminId),
        "00000000-0000-4000-8000-000000000000",
      );
      const semVinculo = await desativar(await abrirSessao(adminId), alheio!.id);
      expect(inexistente.status).toBe(404);
      expect(semVinculo.status).toBe(404);
      expect(await inexistente.json()).toEqual(await semVinculo.json());
    });

    it("engenheiro não desativa ninguém, e a recusa fica registrada", async () => {
      const [eng] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values ('eng2@conv.test','x')
        returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${envA}, ${eng!.id}, 'engenheiro')`;

      const r = await desativar(await abrirSessao(eng!.id), admin2Id);
      expect(r.status).toBe(403);

      const [ev] = await escopo(
        (t) => t<{ params_masked: { action_attempted: string } }[]>`
          select params_masked from audit_log where action = 'authz.denied'
           order by occurred_at desc limit 1`,
      );
      expect(ev!.params_masked.action_attempted).toBe("user.deactivate");
    });
  });

  describe("T070 · escrita da política de retenção (FR-016)", () => {
    const definir = (cookie: string, corpo: unknown) =>
      rotas.retencao.PUT(
        req("/api/retention-policies", { method: "PUT", cookie, body: JSON.stringify(corpo) }),
      );

    it("administrador define o prazo, e a mudança fica auditada", async () => {
      const r = await definir(await abrirSessao(adminId), { retentionDays: 365 });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({
        retention_days: 365,
        source: "politica_da_organizacao",
      });

      const [ev] = await escopo(
        (t) => t<{ params_masked: { field: string; from: number; to: number } }[]>`
          select params_masked from audit_log where action = 'org.update'
           order by occurred_at desc limit 1`,
      );
      expect(ev!.params_masked).toMatchObject({ field: "retention_days", from: 90, to: 365 });
    });

    it("a leitura passa a refletir a política, com a origem correta", async () => {
      const r = await rotas.retencao.GET(
        req("/api/retention-policies", { cookie: await abrirSessao(adminId) }),
      );
      expect(await r.json()).toMatchObject({
        retention_days: 365,
        source: "politica_da_organizacao",
      });
    });

    it("prazo não positivo é recusado", async () => {
      for (const v of [0, -1, 1.5, "365", null]) {
        const r = await definir(await abrirSessao(adminId), { retentionDays: v });
        expect(r.status, `aceitou ${JSON.stringify(v)}`).toBe(400);
      }
    });

    it("engenheiro não altera retenção — é org.update, de administrador", async () => {
      const [eng] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values ('eng3@conv.test','x')
        returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${envA}, ${eng!.id}, 'engenheiro')`;

      const r = await definir(await abrirSessao(eng!.id), { retentionDays: 30 });
      expect(r.status).toBe(403);
    });

    it("o novo prazo NÃO reescreve o vencimento de registros já gravados", async () => {
      // Encurtar retroativamente seria apagar antes da hora o que já estava
      // protegido — o oposto do que uma trilha íntegra permite.
      const [antigo] = await escopo(
        (t) => t<{ retention_until: Date }[]>`
          select retention_until from audit_log order by occurred_at limit 1`,
      );
      await definir(await abrirSessao(adminId), { retentionDays: 7 });
      const [depois] = await escopo(
        (t) => t<{ retention_until: Date }[]>`
          select retention_until from audit_log order by occurred_at limit 1`,
      );
      expect(depois!.retention_until.getTime()).toBe(antigo!.retention_until.getTime());

      await definir(await abrirSessao(adminId), { retentionDays: 90 });
    });
  });

  describe("T069 · administração de organização fora da aplicação (FR-001)", () => {
    it("o script provisiona organização, ambiente e administrador juntos", async () => {
      const bruto = readFileSync(SCRIPT_ORG, "utf8");
      const script = bruto
        .split("\n")
        .filter((l) => !l.trimStart().startsWith("\\set"))
        .join("\n")
        .replaceAll(":'acao'", "'criar'")
        .replaceAll(":'nome'", "'Organizacao Provisionada'")
        .replaceAll(":'slug'", "'provisionada'")
        .replaceAll(":retencao", "120")
        .replaceAll(":frescor", "12")
        .replaceAll(":'ambiente'", "'producao'")
        .replaceAll(":'admin_login'", "'primeiro@provisionada.test'")
        .replaceAll(":'admin_hash'", `'${await hashPassword(segredoSintetico())}'`)
        .replaceAll(":'org_id'", "NULL");

      const cli = postgres(h.container.getConnectionUri(), { max: 1, onnotice: () => {} });
      try {
        await cli.unsafe(script).simple();
      } finally {
        await cli.end();
      }

      const [nova] = await h.admin<{ id: string; retention_days: number }[]>`
        select id, retention_days from organization where slug = 'provisionada'`;
      expect(nova!.retention_days).toBe(120);

      // FR-002: a organização nasce com ao menos um ambiente.
      const [amb] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from environment where org_id = ${nova!.id}`;
      expect(amb!.n).toBe(1);

      // E com quem a administre — senão ninguém entra.
      const [adm] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from user_membership
         where org_id = ${nova!.id} and role = 'admin_plataforma'`;
      expect(adm!.n).toBe(1);

      // O provisionamento entra na trilha da própria organização.
      const [ev] = await h.admin<{ action: string }[]>`
        select action from audit_log where org_id = ${nova!.id}`;
      expect(ev!.action).toBe("org.update");
    });

    it("o slug permanece imutável mesmo sob o papel dono (FR-002)", async () => {
      const falha = await h.admin`
        update organization set slug = 'outro' where slug = 'provisionada'`.then(
        () => null,
        (e: unknown) => e,
      );
      expect(falha).not.toBeNull();
      expect(String(falha)).toMatch(/slug/i);
    });

    it("a aplicação NÃO tem caminho de criação de organização", () => {
      // A decisão de 2026-08-27 tirou o provisionamento do caminho da
      // aplicação. Este teste guarda a ausência: se alguém acrescentar a rota
      // depois, a decisão precisa ser revista de propósito, não por descuido.
      const rotaOrg = join(import.meta.dirname, "../../app/api/organizations");
      expect(() => readFileSync(join(rotaOrg, "route.ts"), "utf8")).toThrow();
    });
  });

  describe("T071 · correlação gerada é registrada (FR-037)", () => {
    it("requisição sem identificador recebe um gerado e o fato é registrado", async () => {
      const linhas: string[] = [];
      const original = process.stdout.write.bind(process.stdout);
      // Captura o que o logger emite, para verificar o registro exigido por
      // FR-037 sem acoplar o teste ao formato interno do logger.
      process.stdout.write = (chunk: string | Uint8Array): boolean => {
        linhas.push(String(chunk));
        return true;
      };

      try {
        await rotas.environments.GET(
          req("/api/environments", { cookie: await abrirSessao(adminId) }),
        );
      } finally {
        process.stdout.write = original;
      }

      const registro = linhas.find((l) => l.includes("correlação gerada pela plataforma"));
      expect(registro, "o fato de a correlação ser gerada não foi registrado").toBeTruthy();
      const json = JSON.parse(registro!) as {
        correlation_generated: boolean;
        correlationId: string;
        path: string;
      };
      expect(json.correlation_generated).toBe(true);
      expect(json.correlationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(json.path).toBe("/api/environments");
    });

    it("requisição COM identificador válido não gera registro — não é ruído", async () => {
      const linhas: string[] = [];
      const original = process.stdout.write.bind(process.stdout);
      // Captura o que o logger emite, para verificar o registro exigido por
      // FR-037 sem acoplar o teste ao formato interno do logger.
      process.stdout.write = (chunk: string | Uint8Array): boolean => {
        linhas.push(String(chunk));
        return true;
      };

      try {
        await rotas.environments.GET(
          req("/api/environments", {
            cookie: await abrirSessao(adminId),
            headers: { "x-correlation-id": "01a04109-7e04-74bb-8b50-780ad42845c5" },
          }),
        );
      } finally {
        process.stdout.write = original;
      }

      expect(linhas.some((l) => l.includes("correlação gerada"))).toBe(false);
    });
  });
});
