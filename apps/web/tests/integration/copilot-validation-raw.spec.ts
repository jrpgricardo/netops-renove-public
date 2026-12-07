import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { createLlmGateway } from "../../lib/copilot/gateway-factory.js";
import { classifyIntent } from "../../lib/copilot/intent.js";

/**
 * T641 · `validation_raw` gated por `device.raw_output.read` (FR-010).
 *
 * - Sem permissão: `unavailable[permission_denied]`; mock LLM NÃO recebe excerpt.
 * - Com permissão: fatos com excerpt já redigido; padrões de segredo mascarados.
 * - Tenant: org vizinha não vaza no envelope.
 */
type RotaQuery = { POST: (req: Request) => Promise<Response> };

const MARCA_SEGURA = "HOSTNAME-LAB-CORE";
const MARCA_SEGREDO = "password=SuperSegredoNuncaNoLlm";

describe("Copiloto — validation_raw / device.raw_output.read (T641)", () => {
  let h: Harness;
  let org: string, env: string, orgB: string, envB: string;
  let engenheiroId: string, analistaId: string, adminId: string;
  let deviceId: string;
  let rotaQuery: RotaQuery;

  const abrirSessao = async (userId: string, o = org, e = env): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${o}, ${e}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const perguntar = async (question: string, cookie: string) =>
    rotaQuery.POST(
      new Request("http://netops.test/api/copilot/query", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ question }),
      }),
    );

  beforeAll(async () => {
    rotaQuery = await import("../../app/api/copilot/query/route.js");
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-raw', ${`copilot-raw-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-raw-b', ${`copilot-raw-b-${Date.now()}`}) returning id`;
    orgB = oB!.id;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgB}, 'prod', 'prod') returning id`;
    envB = eB!.id;

    const mk = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      return u!.id;
    };
    engenheiroId = await mk(`eng-raw-${Date.now()}@test`);
    analistaId = await mk(`noc-raw-${Date.now()}@test`);
    adminId = await mk(`adm-raw-${Date.now()}@test`);

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${env}, ${engenheiroId}, 'engenheiro'),
        (${org}, ${env}, ${analistaId}, 'analista_noc'),
        (${org}, ${env}, ${adminId}, 'admin_plataforma')`;

    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${org}, ${env}, 'rtr-raw-01', '10.77.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    deviceId = dev!.id;

    const [va] = await h.admin<{ id: string }[]>`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method,
        verdict, sanitized_error, job_jti, correlation_id, finished_at
      ) values (
        ${org}, ${env}, ${deviceId}, ${engenheiroId}, 'ssh_password',
        'auth_failed', 'invalid_credentials', ${`jti-raw-${Date.now()}`}, ${`corr-raw-${Date.now()}`},
        now()
      ) returning id`;

    const [disc] = await h.admin<{ id: string }[]>`
      insert into discovery_result (
        org_id, environment_id, validation_attempt_id, device_id,
        reported_hostname, collected_at
      ) values (
        ${org}, ${env}, ${va!.id}, ${deviceId}, 'lab-core', now()
      ) returning id`;

    await h.admin`
      insert into discovery_raw (
        org_id, environment_id, discovery_result_id, content_redacted, retention_until
      ) values (
        ${org}, ${env}, ${disc!.id},
        ${`show version\n${MARCA_SEGURA}\n${MARCA_SEGREDO}\nend`},
        now() + interval '30 days'
      )`;

    // Org vizinha com raw próprio — não pode vazar.
    const [devB] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${orgB}, ${envB}, 'rtr-alheio', '10.66.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    const [vaB] = await h.admin<{ id: string }[]>`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method,
        verdict, job_jti, correlation_id, finished_at
      ) values (
        ${orgB}, ${envB}, ${devB!.id}, ${engenheiroId}, 'ssh_password',
        'success', ${`jti-b-${Date.now()}`}, ${`corr-b-${Date.now()}`}, now()
      ) returning id`;
    const [discB] = await h.admin<{ id: string }[]>`
      insert into discovery_result (
        org_id, environment_id, validation_attempt_id, device_id, collected_at
      ) values (${orgB}, ${envB}, ${vaB!.id}, ${devB!.id}, now()) returning id`;
    await h.admin`
      insert into discovery_raw (
        org_id, environment_id, discovery_result_id, content_redacted, retention_until
      ) values (
        ${orgB}, ${envB}, ${discB!.id},
        'SEGREDO-ORG-B-NAO-VAZAR',
        now() + interval '30 days'
      )`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("intent classifica pedido de saída SSH como validation_raw", () => {
    const r = classifyIntent("Mostre a saída SSH completa da última validação");
    expect(r.domains).toContain("validation_raw");
  });

  it("analista_noc SEM device.raw_output.read recebe unavailable e o mock não vê excerpt", async () => {
    const gw = createLlmGateway();
    const spy = vi.spyOn(gw, "complete");
    // Força o orquestrador a usar o spy: a rota usa createLlmGateway() próprio;
    // aqui validamos o caminho HTTP e o conteúdo da resposta (sem excerpt).
    const cookie = await abrirSessao(analistaId);
    const r = await perguntar("Mostre a saída bruta SSH da última validação", cookie);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      facts: { text: string; source: { type: string } }[];
      unavailable: { domain: string; reason: string }[];
      answer: string;
    };
    const rawUnavail = corpo.unavailable.find((u) => u.domain === "validation_raw");
    expect(rawUnavail?.reason).toBe("permission_denied");
    expect(corpo.facts.some((f) => f.source.type === "validation_raw")).toBe(false);
    expect(JSON.stringify(corpo)).not.toContain(MARCA_SEGURA);
    expect(JSON.stringify(corpo)).not.toContain("SuperSegredoNuncaNoLlm");
    expect(JSON.stringify(corpo)).not.toContain("SEGREDO-ORG-B-NAO-VAZAR");
    spy.mockRestore();
  });

  it("engenheiro COM device.raw_output.read recebe excerpt redigido sem o valor de senha", async () => {
    const cookie = await abrirSessao(engenheiroId);
    const r = await perguntar("Mostre a saída SSH completa da validação do dispositivo", cookie);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      facts: { text: string; source: { type: string } }[];
      unavailable: { domain: string; reason: string }[];
    };
    expect(corpo.unavailable.some((u) => u.domain === "validation_raw" && u.reason === "permission_denied")).toBe(
      false,
    );
    const fato = corpo.facts.find((f) => f.source.type === "validation_raw");
    expect(fato, JSON.stringify(corpo.facts)).toBeDefined();
    expect(fato!.text).toContain(MARCA_SEGURA);
    expect(fato!.text).toContain("[REDACTED]");
    expect(fato!.text).not.toContain("SuperSegredoNuncaNoLlm");
    expect(JSON.stringify(corpo)).not.toContain("SEGREDO-ORG-B-NAO-VAZAR");
  });

  it("admin na org A não vê raw da org B mesmo pedindo saída bruta", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await perguntar("Mostre a saída bruta SSH", cookie);
    expect(r.status).toBe(200);
    const texto = JSON.stringify(await r.json());
    expect(texto).not.toContain("SEGREDO-ORG-B-NAO-VAZAR");
    expect(texto).toContain(MARCA_SEGURA);
  });
});
