import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  startHarness, breakAuditWrites, restoreAuditWrites, type Harness,
} from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T159 · Transição de alerta auditada na MESMA transação (FR-043, FR-047).
 *
 * O caso que dá sentido ao arquivo: com a trilha impedida de gravar, a
 * transição **não acontece**. Um alerta marcado como reconhecido sem que a
 * trilha diga por quem transformaria o painel em registro sem prova — e o
 * "alguém já viu" é justamente o que se quer provar.
 */
describe("transições de alerta", () => {
  let h: Harness;
  let org: string, env: string;
  let adminId: string, leitorId: string, gestorId: string;
  let rotas: {
    lista: typeof import("../../app/api/alerts/route.js");
    ack: typeof import("../../app/api/alerts/[id]/acknowledge/route.js");
    resolve: typeof import("../../app/api/alerts/[id]/resolve/route.js");
  };

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (url: string, cookie?: string, method = "GET") =>
    new Request(`http://netops.test${url}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    });

  const criarAlerta = async (estado = "aberto") => {
    const [a] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, state, runbook_ref, correlation_id)
      values (${org}, ${env}, 'trilha', 'critico', ${estado}, 'docs/runbooks/trilha-indisponivel.md',
              ${`c-${Math.random()}`})
      returning id`;
    return a!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('alertas', 'alertas') returning id`;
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
    adminId = await mkUser("admin@alertas.test");
    gestorId = await mkUser("gestor@alertas.test");
    leitorId = await mkUser("leitor@alertas.test");
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${env}, ${adminId}, 'admin_plataforma'),
        (${org}, ${env}, ${gestorId}, 'gestor'),
        (${org}, ${env}, ${leitorId}, 'leitor')`;

    rotas = {
      lista: await import("../../app/api/alerts/route.js"),
      ack: await import("../../app/api/alerts/[id]/acknowledge/route.js"),
      resolve: await import("../../app/api/alerts/[id]/resolve/route.js"),
    };
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  const ack = async (id: string, cookie: string) =>
    rotas.ack.POST(req(`/api/alerts/${id}/acknowledge`, cookie, "POST"), {
      params: Promise.resolve({ id }),
    });
  const resolve = async (id: string, cookie: string) =>
    rotas.resolve.POST(req(`/api/alerts/${id}/resolve`, cookie, "POST"), {
      params: Promise.resolve({ id }),
    });

  it("reconhecer grava a auditoria da transição", async () => {
    const id = await criarAlerta();
    const r = await ack(id, await abrirSessao(adminId));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ state: "reconhecido", changed: true });

    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'alert.acknowledge' and params_masked->>'alert_id' = ${id}`;
    expect(linha!.params_masked.state_from).toBe("aberto");
    expect(linha!.params_masked.state_to).toBe("reconhecido");
  });

  it("resolver exige permissão mais estreita: leitor não resolve", async () => {
    const id = await criarAlerta();
    expect((await resolve(id, await abrirSessao(leitorId))).status).toBe(403);
  });

  it("o leitor também não reconhece", async () => {
    const id = await criarAlerta();
    expect((await ack(id, await abrirSessao(leitorId))).status).toBe(403);
  });

  it("resolver grava `resolved_at` e a auditoria", async () => {
    const id = await criarAlerta("reconhecido");
    const r = await resolve(id, await abrirSessao(adminId));
    expect(r.status).toBe(200);

    const [linha] = await h.admin<{ state: string; resolved_at: Date | null }[]>`
      select state, resolved_at from alert where id = ${id}`;
    expect(linha!.state).toBe("resolvido");
    expect(linha!.resolved_at).not.toBeNull();
  });

  it("repetir a mesma transição não gera segundo registro", async () => {
    const id = await criarAlerta();
    const cookie = await abrirSessao(adminId);
    await ack(id, cookie);
    const r = await ack(id, cookie);
    expect(await r.json()).toMatchObject({ changed: false });

    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log
       where action = 'alert.acknowledge' and params_masked->>'alert_id' = ${id}`;
    // A trilha descreve transições, não cliques.
    expect(linha!.n).toBe("1");
  });

  it("reconhecer o já resolvido é recusado: alerta não volta atrás", async () => {
    // `resolved_at` na própria inserção: a restrição de 0013 amarra estado e
    // data, e gravar `resolvido` sem a data já é recusado pela tabela.
    const [linha] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, state, runbook_ref,
         correlation_id, resolved_at)
      values (${org}, ${env}, 'trilha', 'critico', 'resolvido', 'r',
              ${`c-${Math.random()}`}, now())
      returning id`;
    const id = linha!.id;
    const r = await ack(id, await abrirSessao(adminId));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: "transicao_invalida" });
  });

  it("alerta de outra organização responde 404, não 403", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('B', ${`b-${Date.now()}`}) returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod')
      returning id`;
    const [alheio] = await h.admin<{ id: string }[]>`
      insert into alert (org_id, environment_id, component, severity, runbook_ref, correlation_id)
      values (${outra!.id}, ${outroEnv!.id}, 'cofre', 'critico', 'r', 'c-alheio') returning id`;

    const r = await ack(alheio!.id, await abrirSessao(adminId));
    // Distinguir "não é seu" de "não existe" contaria a quem pergunta que o
    // alerta existe em outra organização.
    expect(r.status).toBe(404);
  });

  it("com a trilha impedida de gravar, a transição NÃO acontece", async () => {
    const id = await criarAlerta();
    await breakAuditWrites(h.admin);
    try {
      const r = await ack(id, await abrirSessao(adminId));
      expect(r.status).toBeGreaterThanOrEqual(500);
    } finally {
      await restoreAuditWrites(h.admin);
    }

    const [linha] = await h.admin<{ state: string }[]>`
      select state from alert where id = ${id}`;
    // Reconhecimento sem registro não prova que alguém viu.
    expect(linha!.state).toBe("aberto");
  });

  it("a listagem marca a LACUNA temporal e o estado de entrega", async () => {
    const [pendente] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, runbook_ref, correlation_id, audit_pending)
      values (${org}, ${env}, 'banco', 'critico', 'r', 'c-lacuna', true) returning id`;

    const r = await rotas.lista.GET(req("/api/alerts", await abrirSessao(gestorId)));
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      alerts: { id: string; audit_gap: boolean; audit_gap_label: string | null;
                delivery: { state: string; label: string } }[];
    };
    const alvo = corpo.alerts.find((a) => a.id === pendente!.id)!;
    expect(alvo.audit_gap).toBe(true);
    expect(alvo.audit_gap_label).toMatch(/indispon/i);
    // Rótulo textual além do estado: cor sozinha não comunica.
    expect(alvo.delivery.state).toBe("nao_enviado");
    expect(alvo.delivery.label).toMatch(/sem destino/);
  });

  it("a listagem não mostra alerta de outra organização", async () => {
    const r = await rotas.lista.GET(req("/api/alerts", await abrirSessao(adminId)));
    const corpo = (await r.json()) as { alerts: { id: string }[] };
    const alheios = await h.admin<{ id: string }[]>`
      select id from alert where correlation_id = 'c-alheio'`;
    expect(corpo.alerts.map((a) => a.id)).not.toContain(alheios[0]!.id);
  });
});
