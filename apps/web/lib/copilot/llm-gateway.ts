import { DOMAIN_LABELS } from "./registry.js";
import { maxConfidenceForFreshness } from "./data-freshness.js";
import type { CopilotDomain, LlmCompletionInput, LlmCompletionOutput, LlmGateway } from "./types.js";

export type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from "./types.js";
export { CopilotLlmDisabledError } from "./types.js";

/**
 * T620/ADR-0024 · `MockLlmGateway` — o ÚNICO gateway que roda em CI, testes de
 * integração e desenvolvimento local (regra PM 2026-09-02: "mock no CI —
 * nunca chamada HTTP a provedor real nos gates").
 *
 * NUNCA faz chamada de rede, NUNCA lê credencial. A resposta é derivada
 * inteiramente do `LlmContextPayload` recebido: mesma entrada produz sempre a
 * mesma saída, o que é o que torna a suíte contratual do envelope
 * reproduzível sem depender de provedor externo.
 *
 * O que este gateway NÃO decide: quais fatos existem, quais fontes citar,
 * quais domínios ficaram indisponíveis — isso já veio pronto do orquestrador
 * (`context-pack.ts`), porque um fato "sintetizado" pelo LLM deixaria de ser
 * verificável. O mock só narra o que já foi recuperado e classifica a
 * confiança pela pior frescor observada (FR-015).
 */
const LLM_PAYLOAD_KEYS = new Set(["question", "correlationId", "chunks", "unavailable"]);

export class PayloadLlmNaoAutorizadoError extends Error {
  constructor(readonly field: string) {
    super(
      `payload_llm_nao_autorizado: '${field}' não faz parte do envelope autorizado ` +
        "(SR-010) — o mock recusa o que toLlmPayload não deveria ter enviado.",
    );
    this.name = "PayloadLlmNaoAutorizadoError";
  }
}

function assertAuthorizedLlmPayload(input: LlmCompletionInput): void {
  for (const key of Object.keys(input)) {
    if (!LLM_PAYLOAD_KEYS.has(key)) throw new PayloadLlmNaoAutorizadoError(key);
  }
}

export class MockLlmGateway implements LlmGateway {
  readonly name = "mock";

  // eslint-disable-next-line @typescript-eslint/require-await
  async complete(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    assertAuthorizedLlmPayload(input);
    const chunks = input.chunks.filter((c) => c.freshness !== "unavailable");
    const { unavailable } = input;

    if (chunks.length === 0) {
      return {
        answer:
          unavailable.length > 0
            ? "Não encontrei dados autorizados para responder no escopo ativo — veja os itens " +
              "indisponíveis listados abaixo."
            : "Não encontrei registros no escopo ativo para esta pergunta.",
        inferences: [],
        recommendations:
          unavailable.length > 0
            ? [
                {
                  text: `Revisar permissão ou existência dos domínios: ${unavailable
                    .map((u) => u.domain)
                    .join(", ")}.`,
                  rationale: "Nenhum fato pôde ser recuperado nesta consulta.",
                  executable: false,
                },
              ]
            : [],
      };
    }

    const porDominio = new Map<CopilotDomain, typeof chunks>();
    for (const chunk of chunks) {
      const lista = porDominio.get(chunk.domain) ?? [];
      lista.push(chunk);
      porDominio.set(chunk.domain, lista);
    }

    const linhas: string[] = [];
    for (const [domain, lista] of porDominio) {
      linhas.push(`**${DOMAIN_LABELS[domain] ?? domain}**`);
      for (const chunk of lista) linhas.push(`- ${chunk.text}`);
    }

    if (unavailable.length > 0) {
      linhas.push("", "**Indisponível:**");
      for (const item of unavailable) linhas.push(`- ${item.message}`);
    }

    const piorFrescor = chunks.some((c) => c.freshness === "stale_warning")
      ? "stale_warning"
      : "fresh";
    const confidence = maxConfidenceForFreshness(piorFrescor);
    const basedOn = chunks.slice(0, 5).map((c) => `${c.domain}:${c.sourceId}`);

    const inferences =
      piorFrescor === "fresh"
        ? [
            {
              text:
                "Os dados citados acima têm no máximo 24 h e sustentam diagnóstico direto " +
                "sobre o escopo consultado.",
              confidence,
              based_on: basedOn,
            },
          ]
        : [
            {
              text:
                "Parte dos dados citados está desatualizada (mais de 24 h) — trate como " +
                "diagnóstico cauteloso, não como conclusão definitiva (FR-015).",
              confidence,
              based_on: basedOn,
            },
          ];

    const recommendations =
      unavailable.length > 0
        ? [
            {
              text: `Verificar permissão ou disponibilidade dos domínios: ${unavailable
                .map((u) => u.domain)
                .join(", ")}.`,
              rationale: "Um ou mais domínios não puderam ser incluídos nesta resposta.",
              executable: false as const,
            },
          ]
        : [];

    return { answer: linhas.join("\n"), inferences, recommendations };
  }
}
