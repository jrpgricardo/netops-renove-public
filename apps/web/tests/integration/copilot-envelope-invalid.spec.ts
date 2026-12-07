import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/** Ramo `envelope_invalid` do orquestrador (ADR-0026). */
describe("orquestrador — envelope inválido", () => {
  let h: Harness;
  let org: string, env: string, userId: string;

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-env-inv', ${`env-inv-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('env-inv@test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    userId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${userId}, 'admin_plataforma')`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("gateway que devolve recomendação executável reprova antes de persistir", async () => {
    const { orchestrateCopilotQuery } = await import("../../lib/copilot/orchestrate.js");
    const { sql } = await import("../../lib/db/client.js");

    const resultado = await orchestrateCopilotQuery({
      sql,
      ctx: {
        sessionId: "sess-test",
        userId,
        orgId: org,
        environmentId: env,
        correlationId: "corr-http",
        principal: {
          ok: true,
          userId,
          role: "admin_plataforma",
          orgStatus: "ativa",
          unitRestriction: [],
        },
      },
      question: "Status geral dos dispositivos",
      conversationId: null,
      llmGateway: {
        name: "bad-test",
        async complete() {
          await Promise.resolve();
          return {
            answer: "Resposta inválida.",
            inferences: [],
            recommendations: [{ text: "Executar", rationale: "x", executable: true as never }],
          };
        },
      },
    });
    expect(resultado.kind).toBe("envelope_invalid");
  });
});
