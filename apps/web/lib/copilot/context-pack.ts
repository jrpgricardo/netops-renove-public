import { classifyFreshness } from "./data-freshness.js";
import type { ContextChunk, ContextPack, LlmContextPayload, RetrieverResult } from "./types.js";

/**
 * T618/FR-003, FR-010 · Montagem do pacote de contexto do turno.
 *
 * Cap de tamanho por CONTAGEM de chunks (não por tokens — o mock não usa
 * tokenizer, e a contagem já é suficiente para impedir que uma pergunta ampla
 * junte dezenas de fatos de oito domínios num único prompt). `plan.md`
 * chama isso de "truncagem por frescor/relevância": aqui a relevância já foi
 * decidida pelo `LIMIT` de cada retriever, então o corte é só o teto global.
 */
const MAX_TOTAL_CHUNKS = 40;

export function buildContextPack(
  question: string,
  correlationId: string,
  results: readonly RetrieverResult[],
): ContextPack {
  const now = new Date();
  const facts = results.flatMap((r) => r.facts);
  const sources = results.flatMap((r) => r.sources);
  const unavailable = results.flatMap((r) => r.unavailable);

  const chunks: ContextChunk[] = [];
  for (const fact of facts) {
    if (chunks.length >= MAX_TOTAL_CHUNKS) break;
    chunks.push({
      domain: fact.source.type as ContextChunk["domain"],
      sourceId: fact.source.id,
      observedAt: fact.source.timestamp,
      freshness: classifyFreshness(new Date(fact.source.timestamp), now),
      text: fact.text,
    });
  }

  return { question, correlationId, chunks, facts, sources, unavailable };
}

/**
 * A ÚNICA forma que chega ao gateway LLM (SR-009, SR-010): sem `permission`,
 * sem `SourceRef` completo, sem o objeto de fato inteiro — só o texto já
 * resumido pelo retriever e a lista de lacunas. `facts`/`sources` completos
 * ficam no `ContextPack` para o ORQUESTRADOR montar o envelope; nunca
 * atravessam esta função.
 */
export function toLlmPayload(pack: ContextPack): LlmContextPayload {
  // FR-016: fato >7 dias permanece no envelope (histórico); o LLM não o usa
  // para síntese nem inferência operacional.
  return {
    question: pack.question,
    correlationId: pack.correlationId,
    chunks: pack.chunks.filter((c) => c.freshness !== "unavailable"),
    unavailable: pack.unavailable,
  };
}
