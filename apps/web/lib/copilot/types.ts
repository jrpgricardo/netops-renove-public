import type { Action } from "@netops/contracts";
import type { Fact, Inference, Recommendation, SourceRef, UnavailableItem } from "./envelope.js";
import type { FreshnessLabel } from "./data-freshness.js";

/**
 * T603/T605/T636 · Domínios do Copiloto — a MESMA lista da seed de
 * `copilot_source_catalog` (0029 + 0076) e de `contracts/rbac-matrix-4.md`.
 * Um domínio que não está aqui não tem retriever, não tem view e é negado
 * por padrão no registry (ADR-0023, ADR-0025).
 */
export const COPILOT_DOMAINS = [
  "device",
  "validation",
  "validation_raw",
  "discovery",
  "alert",
  "connector",
  "sync",
  "candidate",
  "audit_summary",
  // T636 — diffs/jobs/incidentes/docs (seed 0076 + registry).
  "config_diff",
  "automation_job",
  "incident",
  "docs",
] as const;
export type CopilotDomain = (typeof COPILOT_DOMAINS)[number];

export type SourceCatalogEntry = {
  domain: CopilotDomain;
  rbacAction: Action;
  viewName: string;
};

/** Entidades que o intent router (`intent.ts`) extrai da pergunta. */
export type IntentEntities = {
  deviceId?: string;
  connectorId?: string;
  syncRunId?: string;
  hostOrIp?: string;
  correlationId?: string;
};

export type IntentResult = {
  domains: CopilotDomain[];
  entities: IntentEntities;
};

export type RetrieverParams = IntentEntities & {
  domain: CopilotDomain;
  limit?: number;
};

/** Saída de um retriever: sempre um dos dois, nunca os dois vazios em silêncio. */
export type RetrieverResult = {
  domain: CopilotDomain;
  facts: Fact[];
  sources: SourceRef[];
  unavailable: UnavailableItem[];
};

/** Um "documento" local já resumido — o que efetivamente vai ao LLM. */
export type ContextChunk = {
  domain: CopilotDomain;
  sourceId: string;
  observedAt: string;
  freshness: FreshnessLabel;
  text: string;
};

/**
 * Payload MINIMIZADO que o gateway LLM recebe (SR-009, SR-010). Deliberamente
 * mais estreito que `ContextPack`: sem `permission`, sem `SourceRef`
 * completo — só o texto já resumido e a lacuna. Ver `context-pack.ts`.
 */
export type LlmContextPayload = {
  question: string;
  correlationId: string;
  chunks: ContextChunk[];
  unavailable: UnavailableItem[];
};

/** Pacote completo do turno — o que o ORQUESTRADOR usa para montar o envelope. */
export type ContextPack = {
  question: string;
  correlationId: string;
  chunks: ContextChunk[];
  facts: Fact[];
  sources: SourceRef[];
  unavailable: UnavailableItem[];
};

export type LlmCompletionInput = LlmContextPayload;

export type LlmCompletionOutput = {
  answer: string;
  inferences: Inference[];
  recommendations: Recommendation[];
};

/**
 * Adaptador único ao provedor (ADR-0024). `MockLlmGateway` é o padrão sem chave;
 * `OpenAiCompatibleGateway` ativa-se quando há chave de ambiente/cofre.
 */
export interface LlmGateway {
  readonly name: string;
  complete(input: LlmCompletionInput): Promise<LlmCompletionOutput>;
}

/** Mantido para compatibilidade de import; o gateway real não lança mais isto. */
export class CopilotLlmDisabledError extends Error {
  constructor() {
    super(
      "gateway_llm_desabilitado: nenhuma chave NETOPS_LLM_API_KEY/COPILOT_LLM_API_KEY " +
        "configurada — use MockLlmGateway ou defina a chave no ambiente.",
    );
    this.name = "CopilotLlmDisabledError";
  }
}

export type CopilotConversation = {
  id: string;
  userId: string;
  title: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
};

export type CopilotMessageRole = "user" | "assistant" | "system";

export type CopilotMessage = {
  id: string;
  conversationId: string;
  role: CopilotMessageRole;
  contentMarkdown: string;
  correlationId: string;
  createdAt: Date;
};

export type CopilotQueryAuditRecord = {
  correlationId: string;
  domainsRequested: readonly string[];
  domainsGranted: readonly string[];
  outcome: "sucesso" | "negado" | "erro";
  latencyMs: number | null;
  tokenCountIn: number | null;
  tokenCountOut: number | null;
};
