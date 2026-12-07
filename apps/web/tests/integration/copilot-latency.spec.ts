import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { createLlmGateway } from "../../lib/copilot/gateway-factory.js";
import { percentis } from "../../lib/observability/metrics.js";

/**
 * T643 · Linha de base de latência do Copiloto (SC-004).
 *
 * A pergunta que a medição responde: **o caminho POST /api/copilot/query com
 * MockLlmGateway cabe em p95 ≤ 15 s?** O mock é o único gateway autorizado
 * nos gates (ADR-0024). Estourar o limite abre ADR de orquestração/retriever
 * — nunca autoriza chamada a provedor real para "ficar mais rápido no papel".
 *
 * A linha de base vai para arquivo versionado e **não** contém pergunta,
 * resposta, correlation_id, conversa, identificador de tenant nem segredo.
 */
const OPERACOES = 20;
const LIMITE_P95_MS = 15_000;
const BASELINE = join(
  import.meta.dirname,
  "../../../../docs/performance-baseline-inc4-copilot.json",
);

type RotaQuery = { POST: (req: Request) => Promise<Response> };

type EnvelopeAmostra = {
  facts: unknown[];
  inferences: unknown[];
  unavailable: unknown[];
  sources: unknown[];
};

const PERGUNTAS = [
  "Qual o status do dispositivo rtr-lat-01?",
  "Quais alertas críticos estão abertos?",
  "Status do dispositivo 10.89.0.9",
  "Como está o conector Nautobot neste ambiente?",
] as const;

describe("linha de base de latência do Copiloto (T643, SC-004)", () => {
  let h: Harness;
  let org: string, env: string, engenheiroId: string, leitorId: string;
  let rotaQuery: RotaQuery;

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const perguntar = (question: string, cookie: string) =>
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
      insert into organization (name, slug)
      values ('copilot-lat', ${`copilot-lat-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const mk = async (login: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash)
        values (${login}, ${await hashPassword("senha-longa-de-teste")}) returning id`;
      return u!.id;
    };
    engenheiroId = await mk(`eng-lat-${Date.now()}@test`);
    leitorId = await mk(`lei-lat-${Date.now()}@test`);

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role) values
        (${org}, ${env}, ${engenheiroId}, 'engenheiro'),
        (${org}, ${env}, ${leitorId}, 'leitor')`;

    await h.admin`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state,
        last_validated_at
      ) values (
        ${org}, ${env}, 'rtr-lat-01', '10.89.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'validated',
        now()
      )`;

    await h.admin`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state,
        last_validated_at
      ) values (
        ${org}, ${env}, 'rtr-lat-stale', '10.89.0.9', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale',
        now() - interval '8 days'
      )`;

    await h.admin`
      insert into alert (
        org_id, environment_id, component, severity, state, runbook_ref, correlation_id
      ) values (
        ${org}, ${env}, 'trilha', 'critico', 'aberto',
        'docs/runbooks/sc004-piloto.md', ${`alert-lat-${Date.now()}`}
      )`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("o factory dos gates devolve MockLlmGateway — nunca provedor real", () => {
    expect(createLlmGateway().name).toBe("mock");
  });

  it("respostas cobrem fato, inferência, indisponível e fonte (sem persistir conteúdo)", async () => {
    const cookieEng = await abrirSessao(engenheiroId);
    const cookieLei = await abrirSessao(leitorId);

    const fresco = (await (await perguntar("Qual o status do dispositivo rtr-lat-01?", cookieEng)).json()) as EnvelopeAmostra;
    expect(fresco.facts.length).toBeGreaterThan(0);
    expect(fresco.inferences.length).toBeGreaterThan(0);
    expect(fresco.sources.length).toBeGreaterThan(0);

    const velho = (await (await perguntar("Status do dispositivo 10.89.0.9", cookieEng)).json()) as {
      unavailable: { reason: string }[];
    };
    expect(velho.unavailable.some((u) => u.reason === "stale_data")).toBe(true);

    const conector = (await (
      await perguntar("Como está o conector Nautobot neste ambiente?", cookieLei)
    ).json()) as { unavailable: { domain: string; reason: string }[] };
    expect(
      conector.unavailable.some(
        (u) => u.domain === "connector" && u.reason === "permission_denied",
      ),
    ).toBe(true);
  });

  it(`p95 de POST /api/copilot/query (mock) fica em até ${LIMITE_P95_MS} ms`, async () => {
    const cookie = await abrirSessao(engenheiroId);
    const amostras: { em: Date; duracaoMs: number }[] = [];
    let comFacts = 0;
    let comInferences = 0;
    let comUnavailable = 0;
    let comSources = 0;

    // Aquecimento: primeira requisição paga pool + import — não entra no p95.
    const aquecimento = await perguntar(PERGUNTAS[0], cookie);
    expect(aquecimento.status).toBe(200);

    for (let i = 0; i < OPERACOES; i += 1) {
      const pergunta = PERGUNTAS[i % PERGUNTAS.length]!;
      const em = new Date();
      const inicio = performance.now();
      const r = await perguntar(pergunta, cookie);
      const duracaoMs = performance.now() - inicio;
      expect(r.status).toBe(200);
      const corpo = (await r.json()) as EnvelopeAmostra;
      if (corpo.facts.length > 0) comFacts += 1;
      if (corpo.inferences.length > 0) comInferences += 1;
      if (corpo.unavailable.length > 0) comUnavailable += 1;
      if (corpo.sources.length > 0) comSources += 1;
      amostras.push({ em, duracaoMs });
    }

    const p = percentis(amostras, []);
    expect(p.amostras).toBe(OPERACOES);
    expect(p.p95).not.toBeNull();
    expect(comFacts).toBeGreaterThan(0);
    expect(comInferences).toBeGreaterThan(0);
    expect(comUnavailable).toBeGreaterThan(0);
    expect(comSources).toBeGreaterThan(0);

    const medida = {
      medido_em: new Date().toISOString(),
      requisito: "SC-004",
      limite_p95_ms: LIMITE_P95_MS,
      carga: {
        operacoes: OPERACOES,
        aquecimento: 1,
        gateway: "mock",
        provedor_real: false,
        descricao:
          "POST /api/copilot/query com MockLlmGateway (ADR-0024); amostra serial; " +
          "sem equipamento real e sem chamada HTTP a LLM",
      },
      operacao_medida:
        "POST /api/copilot/query — wall-clock da rota (RBAC + retrievers + mock + envelope)",
      exclusoes:
        "primeira requisição (aquecimento). Conteúdo de conversa, fatos, identificadores " +
        "de tenant e segredos não entram neste artefato.",
      envelope_cobertura: {
        consultas_com_facts: comFacts,
        consultas_com_inferences: comInferences,
        consultas_com_unavailable: comUnavailable,
        consultas_com_sources: comSources,
      },
      resultado: { p50_ms: p.p50, p95_ms: p.p95, amostras: p.amostras },
      veredito: (p.p95 ?? Infinity) <= LIMITE_P95_MS ? "dentro do limite" : "acima do limite",
      nota:
        "Estourar este limite NÃO autoriza provedor LLM real nos gates. A saída é ADR " +
        "avaliando orquestração ou retriever. Meta de produção com provedor real calibra-se no piloto.",
    };
    writeFileSync(BASELINE, `${JSON.stringify(medida, null, 2)}\n`);

    expect(p.p95!).toBeLessThanOrEqual(LIMITE_P95_MS);
  }, 180_000);
});
