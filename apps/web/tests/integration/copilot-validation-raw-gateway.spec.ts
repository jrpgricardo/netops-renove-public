import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { orchestrateCopilotQuery } from "../../lib/copilot/orchestrate.js";
import type { LlmCompletionInput, LlmGateway } from "../../lib/copilot/types.js";

/**
 * T641 · Garante que o MockLlmGateway NÃO recebe excerpt de validation_raw
 * quando o principal não tem `device.raw_output.read` (FR-010).
 */
describe("orquestrador — validation_raw não chega ao gateway sem permissão", () => {
  let h: Harness;
  let org: string, env: string, analistaId: string, engenheiroId: string;

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('raw-gw', ${`raw-gw-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const mk = async (login: string, role: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${env}, ${u!.id}, ${role})`;
      return u!.id;
    };
    analistaId = await mk(`noc-gw-${Date.now()}@test`, "analista_noc");
    engenheiroId = await mk(`eng-gw-${Date.now()}@test`, "engenheiro");

    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${org}, ${env}, 'rtr-gw', '10.55.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    const [va] = await h.admin<{ id: string }[]>`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method,
        verdict, job_jti, correlation_id, finished_at
      ) values (
        ${org}, ${env}, ${dev!.id}, ${engenheiroId}, 'ssh_password',
        'success', ${`jti-gw-${Date.now()}`}, ${`c-gw-${Date.now()}`}, now()
      ) returning id`;
    const [disc] = await h.admin<{ id: string }[]>`
      insert into discovery_result (
        org_id, environment_id, validation_attempt_id, device_id, collected_at
      ) values (${org}, ${env}, ${va!.id}, ${dev!.id}, now()) returning id`;
    await h.admin`
      insert into discovery_raw (
        org_id, environment_id, discovery_result_id, content_redacted, retention_until
      ) values (
        ${org}, ${env}, ${disc!.id}, 'EXCERPT-SOMENTE-COM-PERMISSAO', now() + interval '7 days'
      )`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("analista: gateway.complete não recebe chunk/fact com o excerpt", async () => {
    const { sql } = await import("../../lib/db/client.js");
    const seen: LlmCompletionInput[] = [];
    const gw: LlmGateway = {
      name: "spy-mock",
      async complete(input) {
        await Promise.resolve();
        seen.push(input);
        return { answer: "ok", inferences: [], recommendations: [] };
      },
    };

    const resultado = await orchestrateCopilotQuery({
      sql,
      ctx: {
        sessionId: "s",
        userId: analistaId,
        orgId: org,
        environmentId: env,
        correlationId: "http-corr",
        principal: {
          ok: true,
          userId: analistaId,
          role: "analista_noc",
          orgStatus: "ativa",
          unitRestriction: [],
        },
      },
      question: "Mostre a saída bruta SSH da validação",
      conversationId: null,
      llmGateway: gw,
    });

    expect(resultado.kind).toBe("ok");
    expect(seen).toHaveLength(1);
    const payload = JSON.stringify(seen[0]);
    expect(payload).not.toContain("EXCERPT-SOMENTE-COM-PERMISSAO");
    expect(seen[0]!.unavailable.some((u) => u.domain === "validation_raw" && u.reason === "permission_denied")).toBe(
      true,
    );
  });

  it("engenheiro: gateway recebe texto derivado do excerpt redigido", async () => {
    const { sql } = await import("../../lib/db/client.js");
    const seen: LlmCompletionInput[] = [];
    const gw: LlmGateway = {
      name: "spy-mock",
      async complete(input) {
        await Promise.resolve();
        seen.push(input);
        return {
          answer: "com excerpt",
          inferences: [],
          recommendations: [],
        };
      },
    };

    const resultado = await orchestrateCopilotQuery({
      sql,
      ctx: {
        sessionId: "s2",
        userId: engenheiroId,
        orgId: org,
        environmentId: env,
        correlationId: "http-corr-2",
        principal: {
          ok: true,
          userId: engenheiroId,
          role: "engenheiro",
          orgStatus: "ativa",
          unitRestriction: [],
        },
      },
      question: "Mostre a saída bruta SSH",
      conversationId: null,
      llmGateway: gw,
    });

    expect(resultado.kind).toBe("ok");
    expect(JSON.stringify(seen[0])).toContain("EXCERPT-SOMENTE-COM-PERMISSAO");
  });
});
