import { MockLlmGateway } from "./llm-gateway.js";
import {
  OpenAiCompatibleGateway,
  resolveMaxTokens,
  resolveReasoningEffort,
} from "./openai-compatible-gateway.js";
import type { LlmGateway } from "./types.js";

/**
 * Fábrica do gateway LLM (ADR-0024).
 *
 * - Sem chave → `MockLlmGateway` (CI, testes, ambientes sem provedor).
 * - Com `NETOPS_LLM_API_KEY` ou `COPILOT_LLM_API_KEY` → OpenAI-compatible.
 * A chave vem só de ambiente/cofre injetado — nunca do repositório.
 * `NETOPS_LLM_MAX_TOKENS` (padrão 4096) e `NETOPS_LLM_REASONING_EFFORT`
 * (padrão `low`) alimentam o gateway compatível.
 */
export function createLlmGateway(): LlmGateway {
  const apiKey = (
    process.env.NETOPS_LLM_API_KEY ??
    process.env.COPILOT_LLM_API_KEY ??
    ""
  ).trim();

  if (!apiKey) {
    return new MockLlmGateway();
  }

  const baseUrl = (
    process.env.NETOPS_LLM_BASE_URL ??
    process.env.COPILOT_LLM_BASE_URL ??
    "https://api.openai.com/v1"
  ).trim();
  const model = (
    process.env.NETOPS_LLM_MODEL ??
    process.env.COPILOT_LLM_MODEL ??
    "gpt-4o-mini"
  ).trim();

  return new OpenAiCompatibleGateway({
    baseUrl,
    apiKey,
    model,
    maxTokens: resolveMaxTokens(),
    reasoningEffort: resolveReasoningEffort(),
  });
}
