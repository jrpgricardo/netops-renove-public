import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { resetLimits } from "../../lib/auth/origin.js";
import { ALLOWED_FIELDS } from "../../lib/audit/redact.js";

/**
 * T043 · Cobertura de eventos de FR-012 (SC-002).
 *
 * A pergunta que este arquivo responde não é "o writer sabe gravar?" — isso
 * `audit-atomicity` já cobre. É outra: **cada ação da lista de FR-012 chega
 * de fato à trilha quando acontece pelo caminho real da aplicação?** Um evento
 * declarado em ALLOWED_FIELDS mas nunca emitido por rota nenhuma é uma
 * promessa de auditoria que não existe em execução.
 *
 * Por isso cada caso abaixo dispara a ação pela rota e confere o registro
 * completo: ator, organização, ambiente, alvo, resultado, correlação e
 * horário. As ações que ainda não têm caminho de produção estão listadas
 * explicitamente em PENDENTES — a lista precisa encolher, e o teste falha se
 * alguém remover uma dessas ações do contrato sem implementá-la.
 */

/** Lista literal de FR-012, transcrita do texto do requisito. */
const FR012 = [
  "auth.login", // login bem-sucedido e falho
  "auth.logout", // encerramento de sessão
  "session.switch_scope", // troca de escopo ativo
  "user.create",
  "user.deactivate",
  "environment.create",
  "environment.archive",
  "unit.create",
  "unit.archive",
  "membership.assign",
  "membership.revoke",
  "authz.denied", // negativa de autorização
  "credential.create",
  "credential.rotate",
  "credential.revoke",
  "audit.export",
  "audit.retention_discard",
] as const;

/**
 * Ainda sem caminho de produção nesta fase. Credenciais são a US3 (Fase 5);
 * `user.deactivate` depende da rota de desativação, que entra junto com ela.
 */
const PENDENTES = new Set<string>([
  "credential.create",
  "credential.rotate",
  "credential.revoke",
  "user.deactivate",
]);

/**
 * Produzida FORA do processo da aplicação, por decisão de FR-016: o descarte
 * roda sob o papel administrativo, e a aplicação não tem — nem deve ter —
 * privilégio para emiti-la. A cobertura desta ação é `audit-discard.spec.ts`,
 * que executa o script real. Categoria distinta de PENDENTES: não é atraso de
 * implementação, é o desenho.
 */
const FORA_DA_APLICACAO = new Set<string>(["audit.retention_discard"]);

describe("cobertura de eventos da trilha (FR-012, SC-002)", () => {
  let h: Harness;
  let org: string, envA: string, envB: string;
  let adminId: string, leitorId: string;
  let rotas: {
    login: typeof import("../../app/api/auth/login/route.js");
    logout: typeof import("../../app/api/auth/logout/route.js");
    scope: typeof import("../../app/api/session/scope/route.js");
    environments: typeof import("../../app/api/environments/route.js");
    units: typeof import("../../app/api/operational-units/route.js");
    users: typeof import("../../app/api/users/route.js");
    membership: typeof import("../../app/api/users/[id]/membership/route.js");
    auditExport: typeof import("../../app/api/audit/export/route.js");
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

  const abrirSessao = async (userId: string, envId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${envId}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  /** Último registro de uma ação, lido pelo papel dono sob escopo. */
  const ultimo = async (action: string, envId: string) => {
    const [row] = await h.admin.begin(async (t) => {
      await t`select set_config('app.current_org', ${org}, true)`;
      await t`select set_config('app.current_env', ${envId}, true)`;
      return t<
        {
          org_id: string;
          environment_id: string;
          actor_id: string | null;
          action: string;
          target_type: string | null;
          target_id: string | null;
          outcome: string;
          params_masked: Record<string, unknown>;
          correlation_id: string;
          occurred_at: Date;
          retention_until: Date;
        }[]
      >`select * from audit_log where action = ${action}
         order by occurred_at desc, id desc limit 1`;
    });
    return row;
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('cobertura','cobertura') returning id`;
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
    const mkUser = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login}, ${hash}) returning id`;
      return u!.id;
    };
    adminId = await mkUser("admin@cobertura.test");
    leitorId = await mkUser("leitor@cobertura.test");

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${envA}, ${adminId}, 'admin_plataforma'),
        (${org}, ${envB}, ${adminId}, 'admin_plataforma'),
        (${org}, ${envA}, ${leitorId}, 'leitor')`;

    rotas = {
      login: await import("../../app/api/auth/login/route.js"),
      logout: await import("../../app/api/auth/logout/route.js"),
      scope: await import("../../app/api/session/scope/route.js"),
      environments: await import("../../app/api/environments/route.js"),
      units: await import("../../app/api/operational-units/route.js"),
      users: await import("../../app/api/users/route.js"),
      membership: await import("../../app/api/users/[id]/membership/route.js"),
      auditExport: await import("../../app/api/audit/export/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("toda ação de FR-012 está declarada em ALLOWED_FIELDS (FR-013)", () => {
    const naoDeclaradas = FR012.filter((a) => !(a in ALLOWED_FIELDS));
    expect(naoDeclaradas, `sem lista de permissão: ${naoDeclaradas.join(", ")}`).toEqual([]);
  });

  it("as listas de exceção só contêm ações de FR-012 — não são escape", () => {
    // Impede que alguém "resolva" uma falha acrescentando uma ação qualquer
    // às exceções: só entra aqui o que o próprio requisito lista.
    for (const p of [...PENDENTES, ...FORA_DA_APLICACAO]) {
      expect(FR012 as readonly string[]).toContain(p);
    }
    // E as duas categorias são disjuntas: adiada não é o mesmo que
    // deliberadamente externa.
    for (const p of FORA_DA_APLICACAO) expect(PENDENTES.has(p)).toBe(false);
  });

  describe("ações com caminho de produção nesta fase", () => {
    it("auth.login registra o sucesso e a falha, sem o segredo (FR-012, SR-012)", async () => {
      resetLimits();
      await rotas.login.POST(
        req("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ login: "admin@cobertura.test", password: SEGREDO }),
        }),
      );
      const ok = await ultimo("auth.login", envA);
      expect(ok!.outcome).toBe("sucesso");
      expect(ok!.actor_id).toBe(adminId);

      resetLimits();
      await rotas.login.POST(
        req("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ login: "admin@cobertura.test", password: "errada-mas-longa" }),
        }),
      );
      const falha = await ultimo("auth.login", envA);
      expect(falha!.outcome).toBe("falha");

      // Nenhum dos dois carrega o segredo tentado — só o identificador.
      const registros = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envA}, true)`;
        return t<{ params_masked: Record<string, unknown> }[]>`
          select params_masked from audit_log where action = 'auth.login'`;
      });
      for (const r of registros) {
        expect(JSON.stringify(r.params_masked)).not.toContain(SEGREDO);
      }
    });

    it("auth.logout registra o encerramento", async () => {
      const cookie = await abrirSessao(adminId, envA);
      await rotas.logout.POST(req("/api/auth/logout", { method: "POST", cookie }));
      const ev = await ultimo("auth.logout", envA);
      expect(ev!.outcome).toBe("sucesso");
      expect(ev!.actor_id).toBe(adminId);
      expect(ev!.target_type).toBe("session");
    });

    it("session.switch_scope registra a troca com origem e destino", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.scope.PUT(
        req("/api/session/scope", {
          method: "PUT",
          cookie,
          body: JSON.stringify({ org_id: org, environment_id: envB }),
        }),
      );
      expect(r.status).toBe(200);
      const ev = await ultimo("session.switch_scope", envB);
      expect(ev!.environment_id).toBe(envB);
      expect(ev!.actor_id).toBe(adminId);
    });

    it("user.create registra o login criado, nunca o segredo", async () => {
      const cookie = await abrirSessao(adminId, envA);
      await rotas.users.POST(
        req("/api/users", {
          method: "POST",
          cookie,
          body: JSON.stringify({
            login: "novo@cobertura.test",
            password: SEGREDO,
            role: "engenheiro",
          }),
        }),
      );
      const ev = await ultimo("user.create", envA);
      expect(ev!.outcome).toBe("sucesso");
      expect(JSON.stringify(ev!.params_masked ?? {})).not.toContain(SEGREDO);
    });

    it("environment.create e environment.archive registram o alvo", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const criado = await rotas.environments.POST(
        req("/api/environments", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "Efêmero", slug: "efemero" }),
        }),
      );
      expect(criado.status).toBe(201);
      expect((await ultimo("environment.create", envA))!.outcome).toBe("sucesso");

      // Arquivar exige estar NO ambiente alvo (a rota recusa fora dele, para
      // que a RLS não esconda as dependências do alvo — ver FR-050).
      const emB = await abrirSessao(adminId, envB);
      const arquivado = await rotas.environments.PATCH(
        req("/api/environments", {
          method: "PATCH",
          cookie: emB,
          body: JSON.stringify({ id: envB }),
        }),
      );
      expect(arquivado.status).toBe(204);
      const ev = await ultimo("environment.archive", envB);
      expect(ev!.target_id).toBe(envB);
      await h.admin`update environment set status='ativo' where id = ${envB}`;
    });

    it("unit.create e unit.archive registram o alvo", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const criada = await rotas.units.POST(
        req("/api/operational-units", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "Norte" }),
        }),
      );
      const { id } = (await criada.json()) as { id: string };
      expect((await ultimo("unit.create", envA))!.outcome).toBe("sucesso");

      await rotas.units.PATCH(
        req("/api/operational-units", {
          method: "PATCH",
          cookie,
          body: JSON.stringify({ id }),
        }),
      );
      expect((await ultimo("unit.archive", envA))!.target_id).toBe(id);
    });

    it("membership.assign e membership.revoke registram usuário e ambiente", async () => {
      const cookie = await abrirSessao(adminId, envA);
      await rotas.membership.PUT(
        req(`/api/users/${leitorId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envA, role: "analista_noc" }),
        }),
        { params: Promise.resolve({ id: leitorId }) },
      );
      const atribuido = await ultimo("membership.assign", envA);
      expect(atribuido!.target_id).toBe(leitorId);

      await rotas.membership.PUT(
        req(`/api/users/${leitorId}/membership`, {
          method: "PUT",
          cookie,
          body: JSON.stringify({ environmentId: envA, role: null }),
        }),
        { params: Promise.resolve({ id: leitorId }) },
      );
      expect((await ultimo("membership.revoke", envA))!.target_id).toBe(leitorId);
    });

    it("authz.denied registra a recusa e sobrevive à resposta 403 (FR-009)", async () => {
      // Restaura o perfil de leitor para exercer a negativa.
      await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${envA}, true)`;
        await t`insert into user_membership (org_id, environment_id, user_id, role)
                values (${org}, ${envA}, ${leitorId}, 'leitor')
                on conflict (org_id, environment_id, user_id) do update set role = 'leitor'`;
      });

      const cookie = await abrirSessao(leitorId, envA);
      const r = await rotas.units.POST(
        req("/api/operational-units", {
          method: "POST",
          cookie,
          body: JSON.stringify({ name: "Proibida" }),
        }),
      );
      expect(r.status).toBe(403);
      const ev = await ultimo("authz.denied", envA);
      expect(ev!.outcome).toBe("negado");
      expect(ev!.actor_id).toBe(leitorId);
    });

    it("audit.export registra a própria exportação (FR-015)", async () => {
      const cookie = await abrirSessao(adminId, envA);
      const r = await rotas.auditExport.POST(
        req("/api/audit/export", {
          method: "POST",
          cookie,
          body: JSON.stringify({ from: "2000-01-01T00:00:00Z", to: "2100-01-01T00:00:00Z" }),
        }),
      );
      expect(r.status).toBe(200);
      const ev = await ultimo("audit.export", envA);
      expect(ev!.outcome).toBe("sucesso");
      expect(ev!.actor_id).toBe(adminId);
    });
  });

  it("todo registro gravado tem os campos exigidos por FR-013", async () => {
    const linhas = await h.admin<
      {
        org_id: string | null;
        environment_id: string | null;
        action: string;
        outcome: string;
        correlation_id: string;
        occurred_at: Date;
        retention_until: Date;
      }[]
    >`select org_id, environment_id, action, outcome, correlation_id,
             occurred_at, retention_until from audit_log`;

    expect(linhas.length).toBeGreaterThan(0);
    for (const l of linhas) {
      // Escopo de sistema (B-003 / FR-013): ambos nulos; nunca só um dos dois.
      if (l.org_id === null || l.environment_id === null) {
        expect(l.org_id, `${l.action} escopo de sistema parcial`).toBeNull();
        expect(l.environment_id, `${l.action} escopo de sistema parcial`).toBeNull();
      } else {
        expect(l.org_id, `${l.action} sem organização`).not.toBeNull();
        expect(l.environment_id, `${l.action} sem ambiente`).not.toBeNull();
      }
      expect(l.correlation_id, `${l.action} sem correlação`).toBeTruthy();
      expect(l.occurred_at, `${l.action} sem horário`).toBeInstanceOf(Date);
      // Horário COM fuso: timestamptz sempre normaliza para UTC na leitura.
      expect(l.retention_until.getTime()).toBeGreaterThan(l.occurred_at.getTime());
    }
  });

  it("as ações de FR-012 sem caminho nesta fase estão declaradas como pendentes", async () => {
    const emitidas = new Set(
      (await h.admin<{ action: string }[]>`select distinct action from audit_log`).map(
        (r) => r.action,
      ),
    );
    const semRegistro = FR012.filter(
      (a) => !emitidas.has(a) && !PENDENTES.has(a) && !FORA_DA_APLICACAO.has(a),
    );
    expect(
      semRegistro,
      `ações de FR-012 sem nenhum registro produzido pelo caminho real: ${semRegistro.join(", ")}`,
    ).toEqual([]);
  });
});
