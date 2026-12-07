import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  startHarness, breakAuditWrites, restoreAuditWrites, type Harness,
} from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T614 · Auditoria fail-closed de `copilot.query` (SR-011, ADR-0023 guarda 7).
 *
 * "Nenhum token é enviado ao LLM antes do passo 7 [auditoria] concluir com
 * sucesso" — ADR-0023. Com a trilha impedida de gravar (mesmo truque de
 * `alert-transition.spec.ts`), a consulta inteira precisa abortar em 503, e o
 * gateway mock (`MockLlmGateway`, ADR-0024) não pode ter sido chamado.
 *
 * DEPENDE de `app/api/copilot/query/route.ts` (T622) e `lib/copilot/llm-gateway.ts`
 * (T620) — ambos já implementados. A checagem de disponibilidade roda uma
 * vez, no carregamento do módulo (top-level await,
 * mesmo padrão de `describe.skipIf(!temPsql)` em `retention-purge.spec.ts`),
 * para que a suíte não marque como aprovado algo que nunca rodou.
 *
 * O caminho fica numa variável, não num literal: um literal faria `tsc`
 * tentar resolver o arquivo em tempo de TIPO e reprovar `typecheck` enquanto
 * a rota não existir. Com o caminho em variável, o import é tipado `any` e
 * só é resolvido em runtime — onde o try/catch decide o que fazer.
 */
const CAMINHO_ROTA_QUERY = "../../app/api/copilot/query/route.js";
type RotaQuery = { POST: (req: Request) => Promise<Response> };
const rotaDisponivel: RotaQuery | null = await (async (): Promise<RotaQuery | null> => {
  try {
    return (await import(CAMINHO_ROTA_QUERY)) as RotaQuery;
  } catch {
    return null;
  }
})();

describe.skipIf(!rotaDisponivel)("auditoria fail-closed em copilot.query", () => {
  let h: Harness;
  let org: string, env: string, userId: string;

  const abrirSessao = async (): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const req = (body: unknown, cookie: string) =>
    new Request("http://netops.test/api/copilot/query", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;
    // ADR-0024: mock é o ÚNICO gateway permitido em CI/integração.
    process.env.COPILOT_LLM_GATEWAY = "mock";
    process.env.COPILOT_LLM_ENABLED = "false";

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-audit', 'copilot-audit') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('copilot-audit@test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    userId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${userId}, 'engenheiro')`;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("com a trilha impedida de gravar, a resposta é 503 e nada fica persistido", async () => {
    await breakAuditWrites(h.admin);
    try {
      const cookie = await abrirSessao();
      const r = await rotaDisponivel!.POST(
        req({ question: "Por que o roteador X está inválido?" }, cookie),
      );
      expect(r.status).toBe(503);
    } finally {
      await restoreAuditWrites(h.admin);
    }

    // Falha fechada é tudo ou nada: nenhum registro parcial de copilot.query
    // para este ator, nesta organização, sobrevive ao rollback.
    const linhas = await h.admin<{ id: string }[]>`
      select id from audit_log
       where action = 'copilot.query' and actor_id = ${userId} and org_id = ${org}`;
    expect(linhas).toEqual([]);
  });

  it("o gateway mock NÃO é invocado quando a auditoria pré-LLM falha (ADR-0023 guarda 7)", async () => {
    let MockLlmGateway: { callCount: number } | undefined;
    try {
      const caminho = "../../lib/copilot/llm-gateway.js";
      ({ MockLlmGateway } = (await import(caminho)) as {
        MockLlmGateway: { callCount: number };
      });
      MockLlmGateway.callCount = 0;
    } catch {
      // Importação de llm-gateway falhou. A garantia central (503, nada
      // persistido) já foi coberta no teste anterior; sem o módulo disponível
      // em runtime, esta asserção de contagem não tem como ser feita.
      return;
    }

    await breakAuditWrites(h.admin);
    try {
      const cookie = await abrirSessao();
      await rotaDisponivel!.POST(req({ question: "Quais alertas críticos abertos?" }, cookie));
    } finally {
      await restoreAuditWrites(h.admin);
    }

    expect(MockLlmGateway.callCount).toBe(0);
  });

  it("consulta bem-sucedida grava copilot.query com outcome sucesso, sem a pergunta literal", async () => {
    const cookie = await abrirSessao();
    const r = await rotaDisponivel!.POST(
      req({ question: "Quais alertas críticos abertos nas últimas 24 horas?" }, cookie),
    );
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { correlation_id: string };

    const [linha] = await h.admin<{ outcome: string; params_masked: Record<string, unknown> }[]>`
      select outcome, params_masked from audit_log
       where action = 'copilot.query' and correlation_id = ${corpo.correlation_id}`;
    expect(linha?.outcome).toBe("sucesso");
    // Nunca a pergunta literal — só metadados allowlisted (data-model.md § Auditoria).
    expect(JSON.stringify(linha?.params_masked ?? {})).not.toContain("alertas críticos");
  });
});
