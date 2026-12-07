import { NextResponse } from "next/server";
import { z } from "zod";
import { withRequestIdentity, DomainError } from "@/lib/api/session.js";
import { readJson } from "@/lib/api/guard.js";
import { sql } from "@/lib/db/client.js";
import { createLlmGateway } from "@/lib/copilot/gateway-factory.js";
import { orchestrateCopilotQuery } from "@/lib/copilot/orchestrate.js";

/**
 * T622/FR-001, SR-005, SR-011 · `POST /api/copilot/query` (ADR-0023, ADR-0024).
 *
 * `withRequestIdentity`, NÃO `withRequestContext` — mesmo raciocínio de
 * `connectors/[id]/check` (T326): `orchestrate.ts` chama o `LlmGateway` no
 * meio do turno, e segurar a transação de autenticação até essa chamada
 * voltar prenderia uma conexão do pool pelo tempo do provedor (até 15 s,
 * SC-004). O pool inteiro (`sql`) passa para `orchestrateCopilotQuery`, que
 * abre suas próprias transações curtas — nunca uma atravessando a rede.
 *
 * O gateway vem de `createLlmGateway()` (`gateway-factory.ts`): com
 * `NETOPS_LLM_API_KEY` / `COPILOT_LLM_API_KEY` usa OpenAI-compatible
 * (ex.: Gemini); sem chave, cai no `MockLlmGateway` (CI/labs sem provedor).
 */

const corpoRequisicao = z.object({
  question: z.string().min(1).max(4000),
  conversation_id: z.string().uuid().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return withRequestIdentity(sql, request, async (ctx) => {
    const parsed = corpoRequisicao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(422, "pergunta_invalida");

    const resultado = await orchestrateCopilotQuery({
      sql,
      ctx,
      question: parsed.data.question,
      conversationId: parsed.data.conversation_id ?? null,
      llmGateway: createLlmGateway(),
    });

    switch (resultado.kind) {
      case "ok":
        return NextResponse.json(
          { ...resultado.envelope, conversation_id: resultado.conversationId },
          { headers: { "Cache-Control": "no-store" } },
        );
      case "denied":
        // SR-014: a negativa não descreve o recurso — a auditoria de
        // `authz.denied` já foi gravada dentro de `orchestrateCopilotQuery`.
        return NextResponse.json({ error: "acesso_negado" }, { status: 403 });
      case "conversation_not_found":
      case "conversation_archived":
        // Os dois desfechos respondem IGUAL, de propósito: "não é sua" e
        // "está arquivada" não podem servir de oráculo sobre o que existe em
        // outro escopo (SR-014). O contrato só documenta 422 aqui.
        throw new DomainError(422, "conversa_invalida");
      case "llm_unavailable":
        throw new DomainError(503, "gateway_llm_indisponivel");
      case "envelope_invalid":
        // Falha de síntese, não do cliente — mesmo código de indisponível: o
        // operador não pode corrigir a pergunta para um envelope malformado
        // pelo gateway.
        throw new DomainError(503, "gateway_llm_indisponivel");
    }
  });
}
