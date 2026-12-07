import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { anexarIdentidade } from "@/lib/identity/mtls-context.js";
import { payloadHash } from "@/lib/audit/canonical.js";
import { percentis } from "@/lib/observability/metrics.js";

/**
 * T180 · Linha de base da API interna (FR-038, SC-008).
 *
 * A pergunta que a medição responde: **a fronteira do worker cabe no orçamento
 * de latência?** A ingestão faz, por lote, o que nenhuma rota do 1A.1 fazia —
 * verifica identidade de serviço contra o banco, classifica reenvio contra a
 * trilha e grava com redação reaplicada, tudo numa transação. Se isso estourasse
 * 500 ms no p95, a saída seria ADR avaliando lote maior ou índice — e **nunca**
 * afrouxar a verificação para recuperar desempenho.
 *
 * **A dependência indisponível é EXCLUÍDA da amostra** (FR-038). Medir a latência
 * de um pedido que falhou porque o banco não respondia atribui à aplicação um
 * tempo que não é dela, e faria a meta de latência punir o que a meta de
 * disponibilidade já pune.
 *
 * A linha de base vai para arquivo: um número que só existe na saída do CI não é
 * linha de base, é anedota.
 */
const OPERACOES = 120;
const EVENTOS_POR_LOTE = 5;
const LIMITE_P95_MS = 500;
const BASELINE = join(import.meta.dirname, "../../../../docs/performance-baseline-1a2.json");

describe("linha de base de latência da API interna", () => {
  let h: Harness;
  let POST: (r: Request) => Promise<Response>;

  const DN = "CN=worker-1,O=NetOps";
  const IMPRESSAO = "e".repeat(64);

  const evento = () => {
    const base = {
      action: "worker.identity_rejected",
      outcome: "negado",
      occurred_at: new Date().toISOString(),
      correlation_id: `c-lat-${Math.random()}`,
      params_masked: { reason: "impressao_divergente", subject_dn: "CN=x" },
    };
    return {
      ...base,
      event_id: crypto.randomUUID(),
      payload_schema_version: 1,
      payload_hash: payloadHash(base),
    };
  };

  const pedir = () => {
    const req = new Request("https://web:3443/api/internal/audit-ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        events: Array.from({ length: EVENTOS_POR_LOTE }, evento),
      }),
    });
    anexarIdentidade(req, { subjectDn: DN, fingerprintSha256: IMPRESSAO });
    return POST(req);
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status)
      values ('worker-lat', ${DN}, ${IMPRESSAO}, array['audit.ingest'], 'ativa')`;

    ({ POST } = await import("@/app/api/internal/audit-ingest/route.js"));
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it(`p95 da ingestão fica em até ${LIMITE_P95_MS} ms`, async () => {
    const amostras: { em: Date; duracaoMs: number }[] = [];

    // Aquecimento: a primeira requisição paga a abertura do pool e a
    // compilação do plano. Incluí-la mediria a partida, não o regime.
    await pedir();

    for (let i = 0; i < OPERACOES; i += 1) {
      const em = new Date();
      const inicio = performance.now();
      const r = await pedir();
      const duracaoMs = performance.now() - inicio;
      expect(r.status).toBe(202);
      amostras.push({ em, duracaoMs });
    }

    // Sem indisponibilidade nesta corrida, mas a exclusão é aplicada de
    // qualquer forma: o caminho de medição precisa ser o mesmo que roda quando
    // houver queda, senão o número que se publica veio de outro código.
    const p = percentis(amostras, []);
    expect(p.amostras).toBe(OPERACOES);
    expect(p.p95).not.toBeNull();

    const medida = {
      medido_em: new Date().toISOString(),
      requisito: "FR-038, SC-008",
      limite_p95_ms: LIMITE_P95_MS,
      carga: {
        operacoes: OPERACOES,
        eventos_por_lote: EVENTOS_POR_LOTE,
        descricao:
          "ingestão do worker sob mTLS: verificação de identidade de serviço, " +
          "classificação de reenvio contra a trilha e gravação com redação reaplicada",
      },
      operacao_medida:
        "POST /api/internal/audit-ingest — lote completo, uma transação por lote",
      exclusoes:
        "amostras colhidas durante indisponibilidade de dependência são excluídas (FR-038)",
      resultado: { p50_ms: p.p50, p95_ms: p.p95, amostras: p.amostras },
      veredito: (p.p95 ?? Infinity) <= LIMITE_P95_MS ? "dentro do limite" : "acima do limite",
      nota:
        "Estourar este limite NÃO autoriza afrouxar a verificação de identidade nem a " +
        "redação. A saída seria ADR avaliando tamanho de lote ou índice.",
    };
    writeFileSync(BASELINE, `${JSON.stringify(medida, null, 2)}\n`);

    expect(p.p95!).toBeLessThanOrEqual(LIMITE_P95_MS);
  }, 180_000);

  it("a amostra colhida durante indisponibilidade não entra na conta", () => {
    const queda = { de: new Date("2026-09-02T10:00:00Z"), ate: new Date("2026-09-02T10:05:00Z") };
    const p = percentis(
      [
        { em: new Date("2026-09-02T09:00:00Z"), duracaoMs: 40 },
        { em: new Date("2026-09-02T09:30:00Z"), duracaoMs: 60 },
        { em: new Date("2026-09-02T10:02:00Z"), duracaoMs: 30_000 },
      ],
      [queda],
    );
    // Sem a exclusão, o p95 saltaria para 30 s e a meta de latência puniria o
    // que a de disponibilidade já pune.
    expect(p.amostras).toBe(2);
    expect(p.p95).toBe(60);
  });
});
