import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T621 · Fluxos de conversa e ramos do orquestrador não cobertos pelo smoke.
 */
type RotaQuery = { POST: (req: Request) => Promise<Response> };

describe("fluxos de conversa do Copiloto", () => {
  let h: Harness;
  let org: string, env: string, adminId: string;
  let rotaQuery: RotaQuery;

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const perguntar = async (question: string, cookie: string, conversationId?: string) =>
    rotaQuery.POST(
      new Request("http://netops.test/api/copilot/query", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          question,
          ...(conversationId ? { conversation_id: conversationId } : {}),
        }),
      }),
    );

  beforeAll(async () => {
    rotaQuery = await import("../../app/api/copilot/query/route.js");
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-flow', ${`copilot-flow-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('admin-flow@test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    adminId = u!.id;

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${adminId}, 'admin_plataforma')`;

    await h.admin`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state,
        last_validated_at
      ) values (
        ${org}, ${env}, 'rtr-stale', '10.88.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale',
        now() - interval '8 days'
      )`;

    await h.admin`
      insert into alert (
        org_id, environment_id, component, severity, state, runbook_ref, correlation_id
      ) values (
        ${org}, ${env}, 'trilha', 'critico', 'aberto',
        'docs/runbooks/sc004-piloto.md', ${`alert-flow-${Date.now()}`}
      )`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("continua conversa existente e dispara domínios alert/device", async () => {
    const cookie = await abrirSessao(adminId);
    const r1 = await perguntar("Por que o roteador core está inválido?", cookie);
    expect(r1.status).toBe(200);
    const corpo1 = (await r1.json()) as { conversation_id: string; answer: string };
    expect(corpo1.conversation_id).toBeTruthy();

    const r2 = await perguntar("Quais alertas críticos estão abertos?", cookie, corpo1.conversation_id);
    expect(r2.status).toBe(200);
    const corpo2 = (await r2.json()) as { conversation_id: string; facts: unknown[]; unavailable: unknown[] };
    expect(corpo2.conversation_id).toBe(corpo1.conversation_id);
    expect(corpo2.facts.length + corpo2.unavailable.length).toBeGreaterThan(0);
  });

  it("dado com mais de 7 dias gera indisponibilidade stale_data no retriever", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await perguntar("Status do dispositivo 10.88.0.1", cookie);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { unavailable: { reason: string; domain: string }[] };
    expect(corpo.unavailable.some((u) => u.reason === "stale_data")).toBe(true);
  });

  it("conversa arquivada responde 422", async () => {
    const cookie = await abrirSessao(adminId);
    const r1 = await perguntar("Consulta inicial", cookie);
    const { conversation_id: convId } = (await r1.json()) as { conversation_id: string };
    await h.admin`update copilot_conversation set archived_at = now() where id = ${convId}`;
    const r2 = await perguntar("Continuar conversa", cookie, convId);
    expect(r2.status).toBe(422);
  });

  it("conversation_id inexistente responde 422", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await perguntar(
      "Teste",
      cookie,
      "00000000-0000-4000-8000-000000000001",
    );
    expect(r.status).toBe(422);
  });
});
