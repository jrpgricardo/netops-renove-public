import type { LlmCompletionInput, LlmCompletionOutput, LlmGateway } from "./types.js";
import { DOMAIN_LABELS } from "./registry.js";
import { maxConfidenceForFreshness } from "./data-freshness.js";

/**
 * Gateway OpenAI-compatible (chat/completions).
 *
 * Ativado pela fábrica quando há chave em ambiente/cofre injetado
 * (`NETOPS_LLM_API_KEY` / `COPILOT_LLM_API_KEY`). Sem chave, a fábrica usa o mock.
 * A chave nunca é logada nem devolvida.
 *
 * `max_tokens` vem de `NETOPS_LLM_MAX_TOKENS` (padrão 4096): em Gemini 2.5 o
 * orçamento é compartilhado com o raciocínio interno — 1200 costuma esgotar
 * antes do texto útil. `reasoning_effort` (padrão `low`) só entra no corpo
 * quando o modelo aparenta aceitar (Gemini / família thinking).
 */
export type OpenAiCompatibleConfig = {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs?: number;
  readonly maxTokens?: number;
  readonly reasoningEffort?: string;
};

const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_REASONING_EFFORT = "low";

export function resolveMaxTokens(raw: string | undefined = process.env.NETOPS_LLM_MAX_TOKENS): number {
  const n = Number(raw ?? DEFAULT_MAX_TOKENS);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MAX_TOKENS;
  return Math.floor(n);
}

export function resolveReasoningEffort(
  raw: string | undefined = process.env.NETOPS_LLM_REASONING_EFFORT,
): string {
  const v = (raw ?? DEFAULT_REASONING_EFFORT).trim().toLowerCase();
  return v || DEFAULT_REASONING_EFFORT;
}

/** Provedores que documentam `reasoning_effort` no endpoint OpenAI-compatible. */
export function providerAceitaReasoningEffort(model: string, baseUrl: string): boolean {
  const m = model.toLowerCase();
  const u = baseUrl.toLowerCase();
  return (
    m.includes("gemini") ||
    m.includes("thinking") ||
    u.includes("generativelanguage.googleapis.com") ||
    u.includes("googleapis.com/v1beta/openai")
  );
}

export class OpenAiCompatibleGateway implements LlmGateway {
  readonly name = "openai_compatible";

  constructor(private readonly config: OpenAiCompatibleConfig) {
    if (!config.apiKey.trim()) {
      throw new Error("openai_compatible_sem_chave");
    }
  }

  async complete(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    const chunks = input.chunks.filter((c) => c.freshness !== "unavailable");
    const system = [
      "Você é o Copiloto NetOps (consulta somente leitura).",
      "Responda em português do Brasil.",
      "Use APENAS os fatos autorizados abaixo; não invente inventário, IPs, senhas ou ações.",
      "Nunca sugira executar escrita no equipamento; recomendações são checklist manual.",
      "Se faltar dado, diga o que falta sem especular.",
    ].join(" ");

    const fatos: string[] = [];
    for (const chunk of chunks) {
      const rotulo = DOMAIN_LABELS[chunk.domain] ?? chunk.domain;
      fatos.push(`[${rotulo} · ${chunk.freshness}] ${chunk.text}`);
    }
    for (const u of input.unavailable) {
      fatos.push(`[indisponível · ${u.domain}] ${u.message}`);
    }

    const userContent =
      chunks.length === 0 && input.unavailable.length === 0
        ? `Pergunta: ${input.question}\n\nNenhum fato autorizado no escopo.`
        : `Pergunta: ${input.question}\n\nFatos autorizados:\n${fatos.join("\n")}`;

    const url = `${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const ctrl = new AbortController();
    const timer = setTimeout(
      () => ctrl.abort(),
      this.config.timeoutMs ?? 45_000,
    );

    const maxTokens = this.config.maxTokens ?? resolveMaxTokens();
    const reasoningEffort = this.config.reasoningEffort ?? resolveReasoningEffort();
    const body: Record<string, unknown> = {
      model: this.config.model,
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
    };
    if (providerAceitaReasoningEffort(this.config.model, this.config.baseUrl)) {
      body.reasoning_effort = reasoningEffort;
    }

    let resposta: Response;
    try {
      resposta = await fetch(url, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.apiKey}`,
          "X-Correlation-Id": input.correlationId,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      const msg = e instanceof Error && e.name === "AbortError" ? "timeout" : "rede";
      throw new Error(`llm_provedor_indisponivel:${msg}`);
    } finally {
      clearTimeout(timer);
    }

    if (!resposta.ok) {
      throw new Error(`llm_provedor_http:${resposta.status}`);
    }

    const corpo = (await resposta.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const answer =
      corpo.choices?.[0]?.message?.content?.trim() ||
      "O provedor não devolveu texto utilizável.";

    const piorFrescor = chunks.some((c) => c.freshness === "stale_warning")
      ? "stale_warning"
      : chunks.length > 0
        ? "fresh"
        : "unavailable";
    const confidence = maxConfidenceForFreshness(
      piorFrescor === "unavailable" ? "stale_warning" : piorFrescor,
    );
    const basedOn = chunks.slice(0, 5).map((c) => `${c.domain}:${c.sourceId}`);

    return {
      answer,
      inferences:
        chunks.length > 0
          ? [
              {
                text:
                  piorFrescor === "stale_warning"
                    ? "Parte dos dados citados pode estar desatualizada — trate com cautela."
                    : "Resposta ancorada nos fatos autorizados recuperados neste escopo.",
                confidence,
                based_on: basedOn,
              },
            ]
          : [],
      recommendations: [],
    };
  }
}
