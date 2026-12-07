import type postgres from "postgres";
import { decide } from "@/lib/rbac/engine.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { withScope, type Scope } from "@/lib/scope/context.js";
import type { RequestContext } from "@/lib/api/session.js";
import { uuidV7 } from "@/lib/observability/correlation.js";
import { log } from "@/lib/observability/logger.js";
import { classifyIntent } from "./intent.js";
import { resolveGenericRetriever } from "./retrievers/index.js";
import { buildContextPack, toLlmPayload } from "./context-pack.js";
import { buildDataFreshness } from "./data-freshness.js";
import { parseEnvelope, EnvelopeInvalidoError, type CopilotEnvelope } from "./envelope.js";
import type { LlmGateway, RetrieverResult } from "./types.js";

/**
 * T621/FR-001–FR-006, SR-005, SR-011 · Orquestrador do turno do Copiloto.
 *
 * DUAS TRANSAÇÕES CURTAS, nunca uma atravessando a chamada ao LLM — mesmo
 * raciocínio de `withRequestIdentity` (session.ts): seguraria uma conexão do
 * pool pelo tempo do timeout do provedor (até 15 s, SC-004), e um provedor
 * lento esvaziaria o pool para a plataforma inteira.
 *
 *   FASE 1 (transação curta) — RBAC de `copilot.query` → validação de
 *   conversa → intent → retrievers → auditoria `copilot.query` GRAVADA ANTES
 *   do LLM (SR-011). Se o INSERT da trilha falhar, a transação inteira
 *   reverte — nem os retrievers "aconteceram", e o LLM nunca é chamado.
 *
 *   FASE 2 (fora de transação) — chamada ao `LlmGateway`. Falha aqui vira
 *   503 (`llm_unavailable`); a auditoria da fase 1 já registrou que a
 *   consulta foi AUTORIZADA e RECUPERADA — o que faltou foi só a síntese.
 *
 *   FASE 3 (transação curta) — persiste conversa/mensagens. Falhar aqui NÃO
 *   invalida a resposta já entregue (a trilha e o LLM já concluíram): é
 *   reportada, não propagada como erro ao operador.
 */

export type OrchestrateInput = {
  sql: postgres.Sql;
  ctx: RequestContext;
  question: string;
  conversationId: string | null;
  llmGateway: LlmGateway;
};

export type OrchestrateResult =
  | { kind: "ok"; envelope: CopilotEnvelope; conversationId: string }
  | { kind: "denied" }
  | { kind: "conversation_not_found" }
  | { kind: "conversation_archived" }
  | { kind: "llm_unavailable" }
  | { kind: "envelope_invalid" };

type Fase1Ok = {
  ok: true;
  contextPack: ReturnType<typeof buildContextPack>;
  conversationTitle: string;
};
type Fase1Falha = {
  ok: false;
  reason: "denied" | "conversation_not_found" | "conversation_archived";
};

async function executarFase1(
  sql: postgres.Sql,
  ctx: RequestContext,
  scope: Scope,
  question: string,
  conversationId: string | null,
  turnCorrelationId: string,
  startedAt: number,
): Promise<Fase1Ok | Fase1Falha> {
  return withScope(sql, scope, async (tx) => {
    const principal = { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction };

    const decision = decide(principal, "copilot.query");
    if (!decision.allowed) {
      // Negativa RBAC sobrevive à resposta (SR-012): DEVOLVIDA, não lançada —
      // lançar abortaria a transação e levaria o registro junto (guard.ts).
      await recordAudit(tx, scope, {
        action: "authz.denied",
        outcome: "negado",
        actorId: ctx.userId,
        targetType: "action",
        targetId: ctx.sessionId,
        params: { action_attempted: "copilot.query", reason: decision.reason },
        correlationId: ctx.correlationId,
      });
      return { ok: false, reason: "denied" };
    }

    if (conversationId) {
      const [conversa] = await tx<{ user_id: string; archived_at: Date | null }[]>`
        select user_id, archived_at from copilot_conversation where id = ${conversationId}`;
      // RLS já recortou pelo par; "não é seu" e "não existe" respondem igual
      // — a mensagem de erro não pode servir de oráculo sobre o que existe.
      if (!conversa || conversa.user_id !== ctx.userId) {
        return { ok: false, reason: "conversation_not_found" };
      }
      if (conversa.archived_at) return { ok: false, reason: "conversation_archived" };
    }

    const intent = classifyIntent(question);
    const results: RetrieverResult[] = [];
    for (const domain of intent.domains) {
      results.push(await resolveGenericRetriever(tx, principal, { domain, ...intent.entities }));
    }

    const domainsGranted = results.filter((r) => r.facts.length > 0).map((r) => r.domain);
    const contextPack = buildContextPack(question, turnCorrelationId, results);
    const latencyMs = Date.now() - startedAt;

    // SR-011: gravado ANTES do LLM, na mesma transação dos retrievers acima.
    // Falhar aqui (disco cheio, trigger, privilégio revogado) reverte TUDO —
    // fail-closed sem precisar de lógica extra, é propriedade do `sql.begin`.
    await recordAudit(tx, scope, {
      action: "copilot.query",
      outcome: "sucesso",
      actorId: ctx.userId,
      targetType: "copilot_conversation",
      targetId: conversationId,
      params: {
        conversation_id: conversationId,
        correlation_id: turnCorrelationId,
        domains_granted: domainsGranted,
        outcome: "sucesso",
        latency_ms: latencyMs,
      },
      correlationId: turnCorrelationId,
    });

    await tx`
      insert into copilot_query_audit
        (org_id, environment_id, user_id, correlation_id, domains_requested, domains_granted,
         outcome, latency_ms)
      values (${scope.orgId}, ${scope.environmentId}, ${ctx.userId}, ${turnCorrelationId},
              ${intent.domains}, ${domainsGranted}, 'sucesso', ${latencyMs})`;

    return { ok: true, contextPack, conversationTitle: question.slice(0, 120) };
  });
}

export async function orchestrateCopilotQuery({
  sql,
  ctx,
  question,
  conversationId,
  llmGateway,
}: OrchestrateInput): Promise<OrchestrateResult> {
  // ADR-0026: o correlation_id do TURNO nasce aqui, antes de qualquer
  // retriever ou chamada ao LLM — deliberadamente distinto do correlation_id
  // da requisição HTTP (`ctx.correlationId`, que segue no cabeçalho de
  // resposta): o turno pode ser reencadeado ou reexecutado sem herdar a
  // correlação de transporte.
  const turnCorrelationId = uuidV7();
  const scope: Scope = { orgId: ctx.orgId, environmentId: ctx.environmentId };
  const startedAt = Date.now();

  let fase1: Fase1Ok | Fase1Falha;
  try {
    fase1 = await executarFase1(
      sql,
      ctx,
      scope,
      question,
      conversationId,
      turnCorrelationId,
      startedAt,
    );
  } catch (err) {
    // A auditoria pré-LLM não pôde ser persistida (ou os retrievers/decisão
    // RBAC lançaram por outro motivo) — 503, e o gateway abaixo NUNCA é
    // invocado. A ordem no código É a garantia (SR-011).
    log.error("falha na fase de recuperação/auditoria do copiloto", err, {
      correlationId: turnCorrelationId,
    });
    return { kind: "llm_unavailable" };
  }

  if (!fase1.ok) {
    if (fase1.reason === "denied") return { kind: "denied" };
    if (fase1.reason === "conversation_not_found") return { kind: "conversation_not_found" };
    return { kind: "conversation_archived" };
  }

  // Fase 2 — FORA de transação, de propósito (ver cabeçalho do arquivo).
  let completion;
  try {
    completion = await llmGateway.complete(toLlmPayload(fase1.contextPack));
  } catch {
    return { kind: "llm_unavailable" };
  }

  const dataFreshness = buildDataFreshness(
    fase1.contextPack.sources.map((s) => ({ domain: s.type, observedAt: new Date(s.timestamp) })),
  );

  let envelope: CopilotEnvelope;
  try {
    envelope = parseEnvelope({
      answer: completion.answer,
      facts: fase1.contextPack.facts,
      inferences: completion.inferences,
      unavailable: fase1.contextPack.unavailable,
      sources: fase1.contextPack.sources,
      recommendations: completion.recommendations,
      correlation_id: turnCorrelationId,
      data_freshness: dataFreshness,
    });
  } catch (err) {
    if (err instanceof EnvelopeInvalidoError) {
      log.error("envelope do copiloto reprovado no schema", err, { correlationId: turnCorrelationId });
      return { kind: "envelope_invalid" };
    }
    throw err;
  }

  // Fase 3 — persistência do histórico. Falhar aqui NÃO desfaz a fase 1
  // (já commitada) nem invalida a resposta que o operador vai receber: a
  // consulta aconteceu, foi auditada e respondida. Ver cabeçalho do arquivo.
  let finalConversationId = conversationId;
  try {
    finalConversationId = await withScope(sql, scope, async (tx) => {
      let convId = conversationId;
      if (!convId) {
        const [criada] = await tx<{ id: string }[]>`
          insert into copilot_conversation (org_id, environment_id, user_id, title)
          values (${scope.orgId}, ${scope.environmentId}, ${ctx.userId}, ${fase1.conversationTitle})
          returning id`;
        convId = criada!.id;
      } else {
        await tx`update copilot_conversation set updated_at = now() where id = ${convId}`;
      }

      await tx`
        insert into copilot_message
          (conversation_id, org_id, environment_id, role, content_markdown, correlation_id)
        values (${convId}, ${scope.orgId}, ${scope.environmentId}, 'user', ${question}, ${turnCorrelationId})`;

      await tx`
        insert into copilot_message
          (conversation_id, org_id, environment_id, role, content_markdown, envelope_json, correlation_id)
        values (${convId}, ${scope.orgId}, ${scope.environmentId}, 'assistant', ${envelope.answer},
                ${tx.json(envelope)}, ${turnCorrelationId})`;

      return convId;
    });
  } catch (err) {
    log.error("falha ao persistir histórico do copiloto — resposta já entregue", err, {
      correlationId: turnCorrelationId,
    });
  }

  return { kind: "ok", envelope, conversationId: finalConversationId ?? conversationId ?? "" };
}
