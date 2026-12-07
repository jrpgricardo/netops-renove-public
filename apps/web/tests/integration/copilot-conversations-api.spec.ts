import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { withScope } from "../../lib/scope/context.js";
import { authorize } from "../../lib/api/guard.js";
import type { RequestContext } from "../../lib/api/session.js";
import { uuidV7 } from "../../lib/observability/correlation.js";
import type { Role } from "@netops/contracts";

/**
 * T623/T624 · `GET /api/copilot/conversations` e `[id]` — listagem e detalhe
 * com RBAC, RLS, sanitização, retenção e isolamento cross-tenant.
 *
 * Complementa `copilot-conversation-flow.spec.ts` (POST query) e
 * `copilot-isolation.spec.ts` (RLS via withScope): aqui o caminho é a rota
 * HTTP real com sessão autenticada.
 */
type RotasConversas = {
  lista: typeof import("../../app/api/copilot/conversations/route.js");
  item: typeof import("../../app/api/copilot/conversations/[id]/route.js");
};

const RAIZ = join(import.meta.dirname, "../../../..");
const SCRIPT_PURGA = "db/maintenance/purge_copilot_conversations.sql";

const temPsql = (() => {
  try {
    execFileSync("psql", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const envelopeAssistente = () => ({
  answer: "Resposta sanitizada sobre o dispositivo.",
  facts: [
    {
      text: "Dispositivo em estado stale.",
      source: {
        type: "device",
        id: "22222222-2222-7222-8222-222222222222",
        observed_at: "2026-09-01T10:00:00Z",
        permission: "device.read",
      },
    },
  ],
  inferences: [],
  unavailable: [],
  sources: [
    {
      type: "device",
      id: "22222222-2222-7222-8222-222222222222",
      observed_at: "2026-09-01T10:00:00Z",
      permission: "device.read",
    },
  ],
  recommendations: [{ text: "Verificar validação.", executable: false }],
  correlation_id: uuidV7(),
  data_freshness: { oldest_observed_at: "2026-09-01T10:00:00Z", stale_domains: [] },
});

describe("rotas GET /api/copilot/conversations", () => {
  let h: Harness;
  let org: string;
  let env: string;
  let envLab: string;
  let orgB: string;
  let envB: string;
  let adminId: string;
  let engId: string;
  let leitorId: string;
  let rotas: RotasConversas;
  let urlPsql: string;

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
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

  const inserirConversa = async (
    userId: string,
    titulo: string,
    o = org,
    e = env,
    opts: { criadaHaDias?: number; comMensagens?: boolean } = {},
  ) => {
    const dias = opts.criadaHaDias ?? 0;
    const [c] = await h.admin<{ id: string }[]>`
      insert into copilot_conversation (org_id, environment_id, user_id, title, created_at, updated_at)
      values (${o}, ${e}, ${userId}, ${titulo},
              now() - (${String(dias)} || ' days')::interval,
              now() - (${String(dias)} || ' days')::interval)
      returning id`;
    if (opts.comMensagens !== false) {
      const cid = uuidV7();
      await h.admin`
        insert into copilot_message (conversation_id, org_id, environment_id, role, content_markdown, correlation_id)
        values (${c!.id}, ${o}, ${e}, 'user', ${`pergunta: ${titulo}`}, ${cid})`;
      await h.admin`
        insert into copilot_message (conversation_id, org_id, environment_id, role, content_markdown, envelope_json, correlation_id)
        values (${c!.id}, ${o}, ${e}, 'assistant', 'resposta sanitizada', ${h.admin.json(envelopeAssistente())}, ${cid})`;
    }
    return c!.id;
  };

  const purgar = (orgId: string) => {
    const args = ["-v", "ON_ERROR_STOP=1", "-v", `org_id=${orgId}`, "-v", "executor=operador.teste", "-v", "reason=retencao", "-f", join(RAIZ, SCRIPT_PURGA)];
    const r = spawnSync("psql", [urlPsql, ...args], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${r.stdout ?? ""}${r.stderr ?? ""}`);
  };

  beforeAll(async () => {
    h = await startHarness();
    urlPsql = h.container.getConnectionUri();
    process.env.DATABASE_URL = h.appUrl;

    const ts = Date.now();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-conv-api', ${`copilot-conv-api-${ts}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [elab] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'lab', 'lab') returning id`;
    envLab = elab!.id;

    const [o2] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-conv-b', ${`copilot-conv-b-${ts}`}) returning id`;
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
    adminId = await mk(`admin-conv-${ts}@test`, "admin_plataforma");
    engId = await mk(`eng-conv-${ts}@test`, "engenheiro");
    leitorId = await mk(`leitor-conv-${ts}@test`, "leitor");

    rotas = {
      lista: await import("../../app/api/copilot/conversations/route.js"),
      item: await import("../../app/api/copilot/conversations/[id]/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("lista só conversas do usuário autenticado no escopo org/env ativo", async () => {
    const convEng = await inserirConversa(engId, "conversa-do-engenheiro");
    const convAdmin = await inserirConversa(adminId, "conversa-do-admin");
    await inserirConversa(engId, "conversa-outro-ambiente", org, envLab);

    const cookie = await abrirSessao(engId);
    const r = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");

    const corpo = (await r.json()) as {
      conversations: { id: string; title: string | null }[];
    };
    const ids = corpo.conversations.map((c) => c.id);
    expect(ids).toContain(convEng);
    expect(ids).not.toContain(convAdmin);
    expect(corpo.conversations.filter((c) => c.title === "conversa-outro-ambiente")).toHaveLength(0);
  });

  it("listagem expõe metadados sanitizados — sem mensagens nem prompt bruto", async () => {
    await inserirConversa(leitorId, "meta-sanitizada-leitor");
    const cookie = await abrirSessao(leitorId);
    const r = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
    expect(r.status).toBe(200);

    const texto = await r.text();
    expect(texto).not.toMatch(/content_markdown|envelope_json|messages|prompt/i);

    const corpo = JSON.parse(texto) as {
      conversations: Record<string, unknown>[];
    };
    for (const item of corpo.conversations) {
      expect(Object.keys(item).sort()).toEqual(
        ["archived_at", "created_at", "id", "title", "updated_at"].sort(),
      );
    }
  });

  it("listagem respeita limite de 100 conversas mais recentes por updated_at", async () => {
    const [uLim] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`lim-${Date.now()}@test`}, 'h') returning id`;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${uLim!.id}, 'engenheiro')`;

    for (let i = 0; i < 101; i++) {
      await h.admin`
        insert into copilot_conversation (org_id, environment_id, user_id, title, updated_at)
        values (${org}, ${env}, ${uLim!.id}, ${`bulk-${i}`}, now() - (${String(100 - i)} || ' minutes')::interval)`;
    }

    const cookie = await abrirSessao(uLim!.id);
    const r = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { conversations: unknown[] };
    expect(corpo.conversations).toHaveLength(100);
  });

  it("GET by id retorna mensagens sanitizadas com envelope só em assistant", async () => {
    const convId = await inserirConversa(engId, "detalhe-com-envelope");
    const cookie = await abrirSessao(engId);
    const r = await rotas.item.GET(req(`/api/copilot/conversations/${convId}`, { cookie }), {
      params: Promise.resolve({ id: convId }),
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");

    const corpo = (await r.json()) as {
      id: string;
      title: string;
      messages: {
        role: string;
        content_markdown: string;
        envelope: Record<string, unknown> | null;
      }[];
    };
    expect(corpo.id).toBe(convId);
    expect(corpo.messages.length).toBeGreaterThanOrEqual(2);

    const userMsg = corpo.messages.find((m) => m.role === "user");
    const assistMsg = corpo.messages.find((m) => m.role === "assistant");
    expect(userMsg?.envelope).toBeNull();
    expect(userMsg?.content_markdown).toContain("pergunta:");
    expect(assistMsg?.envelope).not.toBeNull();
    expect(typeof assistMsg?.envelope?.["answer"]).toBe("string");
    expect(Array.isArray(assistMsg?.envelope?.["facts"])).toBe(true);
    expect(typeof assistMsg?.envelope?.["correlation_id"]).toBe("string");
    expect(assistMsg?.envelope).not.toHaveProperty("prompt");
  });

  it("GET by id inexistente ou alheio responde 404 cego", async () => {
    const convOutro = await inserirConversa(adminId, "nao-e-do-eng");
    const cookie = await abrirSessao(engId);

    const r1 = await rotas.item.GET(
      req(`/api/copilot/conversations/${convOutro}`, { cookie }),
      { params: Promise.resolve({ id: convOutro }) },
    );
    expect(r1.status).toBe(404);
    expect(await r1.json()).toEqual({ error: "conversa_nao_encontrada" });

    const fakeId = "00000000-0000-4000-8000-000000000001";
    const r2 = await rotas.item.GET(req(`/api/copilot/conversations/${fakeId}`, { cookie }), {
      params: Promise.resolve({ id: fakeId }),
    });
    expect(r2.status).toBe(404);
    expect(await r2.json()).toEqual({ error: "conversa_nao_encontrada" });
  });

  it("RLS: org vizinha não vê conversas na listagem nem por id", async () => {
    const [uB] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`user-b-${Date.now()}@test`}, 'h') returning id`;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${orgB}, ${envB}, ${uB!.id}, 'engenheiro')`;

    const convA = await inserirConversa(engId, "org-a-secreta");
    const cookieB = await abrirSessao(uB!.id, orgB, envB);

    const lista = await rotas.lista.GET(req("/api/copilot/conversations", { cookie: cookieB }));
    expect(lista.status).toBe(200);
    const idsLista = ((await lista.json()) as { conversations: { id: string }[] }).conversations.map(
      (c) => c.id,
    );
    expect(idsLista).not.toContain(convA);

    const detalhe = await rotas.item.GET(req(`/api/copilot/conversations/${convA}`, { cookie: cookieB }), {
      params: Promise.resolve({ id: convA }),
    });
    expect(detalhe.status).toBe(404);
    expect(await detalhe.json()).toEqual({ error: "conversa_nao_encontrada" });
  });

  it("RLS: ambiente vizinho na mesma org não aparece na listagem nem por id", async () => {
    const convLab = await inserirConversa(engId, "conversa-lab", org, envLab);
    const cookie = await abrirSessao(engId, org, env);

    const lista = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
    const ids = ((await lista.json()) as { conversations: { id: string }[] }).conversations.map((c) => c.id);
    expect(ids).not.toContain(convLab);

    const detalhe = await rotas.item.GET(req(`/api/copilot/conversations/${convLab}`, { cookie }), {
      params: Promise.resolve({ id: convLab }),
    });
    expect(detalhe.status).toBe(404);
  });

  it("leitor com copilot.conversation.read lista e lê as próprias conversas", async () => {
    const convLeitor = await inserirConversa(leitorId, "conversa-leitor-propria");
    const cookie = await abrirSessao(leitorId);

    const lista = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
    expect(lista.status).toBe(200);
    const ids = ((await lista.json()) as { conversations: { id: string }[] }).conversations.map((c) => c.id);
    expect(ids).toContain(convLeitor);

    const detalhe = await rotas.item.GET(req(`/api/copilot/conversations/${convLeitor}`, { cookie }), {
      params: Promise.resolve({ id: convLeitor }),
    });
    expect(detalhe.status).toBe(200);
    expect(((await detalhe.json()) as { id: string }).id).toBe(convLeitor);
  });

  it("papel sem copilot.conversation.read recebe 403 nas rotas (SR-012)", async () => {
    const contexto = (role: Role, correlationId: string, userId: string): RequestContext => ({
      sessionId: `sess-${correlationId}`,
      userId,
      orgId: org,
      environmentId: env,
      principal: { ok: true, userId, role, orgStatus: "ativa", unitRestriction: [] },
      correlationId,
    });

    const cid = uuidV7();
    const ctx = contexto("papel_sem_conversation_read" as Role, cid, engId);
    const negado = await withScope(h.app, { orgId: org, environmentId: env }, (tx) =>
      authorize(tx, ctx, "copilot.conversation.read"),
    );
    expect(negado).not.toBeNull();
    expect(negado!.status).toBe(403);
    expect(await negado!.json()).toEqual({ error: "acesso_negado" });

    const [linha] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'authz.denied' and correlation_id = ${cid}`;
    expect(linha?.params_masked["action_attempted"]).toBe("copilot.conversation.read");
  });

  it("os cinco perfis reais têm copilot.conversation.read — regressão da matriz 4", async () => {
    for (const role of ["admin_plataforma", "gestor", "engenheiro", "analista_noc", "leitor"] as const) {
      const cid = uuidV7();
      const ctx: RequestContext = {
        sessionId: `sess-${cid}`,
        userId: engId,
        orgId: org,
        environmentId: env,
        principal: { ok: true, userId: engId, role, orgStatus: "ativa", unitRestriction: [] },
        correlationId: cid,
      };
      const negado = await withScope(h.app, { orgId: org, environmentId: env }, (tx) =>
        authorize(tx, ctx, "copilot.conversation.read"),
      );
      expect(negado, `${role} foi negado`).toBeNull();
    }
  });

  describe.skipIf(!temPsql)("retenção 90 dias via expurgo — conversas vencidas somem das rotas GET", () => {
    it("listagem e detalhe não retornam conversa expurgada", async () => {
      const [uRet] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${`ret-${Date.now()}@test`}, 'h') returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${env}, ${uRet!.id}, 'engenheiro')`;

      const recente = await inserirConversa(uRet!.id, "conv-recente-ret", org, env, { criadaHaDias: 30 });
      const antiga = await inserirConversa(uRet!.id, "conv-antiga-ret", org, env, { criadaHaDias: 120 });

      purgar(org);

      const cookie = await abrirSessao(uRet!.id);
      const lista = await rotas.lista.GET(req("/api/copilot/conversations", { cookie }));
      const ids = ((await lista.json()) as { conversations: { id: string }[] }).conversations.map((c) => c.id);
      expect(ids).toContain(recente);
      expect(ids).not.toContain(antiga);

      const detalhe = await rotas.item.GET(req(`/api/copilot/conversations/${antiga}`, { cookie }), {
        params: Promise.resolve({ id: antiga }),
      });
      expect(detalhe.status).toBe(404);
    });
  });
});
