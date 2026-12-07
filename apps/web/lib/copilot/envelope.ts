import { z } from "zod";

/**
 * T610/ADR-0026 · Envelope de resposta do Copiloto — schema único e versionado.
 *
 * Fato, inferência e indisponível são formas DIFERENTES de propósito
 * (Constitution VII, FR-002–FR-006): a UI e a auditoria dependem de conseguir
 * distinguir uma da outra sem inspecionar texto livre. O schema é o contrato
 * — `orchestrate.ts` NUNCA devolve um objeto que não passou por
 * `parseEnvelope`, e `copilot_message.envelope_json` guarda exatamente o que
 * passou.
 */

export const CONFIDENCE_LEVELS = ["alta", "media", "baixa"] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const UNAVAILABLE_REASONS = [
  "permission_denied",
  "not_found",
  "stale_data",
  "out_of_scope",
  "policy",
] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

export const sourceRefSchema = z.object({
  type: z.string().min(1),
  id: z.string().min(1),
  correlationId: z.string().nullable(),
  timestamp: z.string().min(1),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const factSchema = z.object({
  text: z.string().min(1).max(2000),
  source: sourceRefSchema,
  // Ação RBAC que autorizou a leitura (FR-003) — string, não `Action` de
  // `@netops/contracts`: o schema de envelope não deve depender do pacote de
  // contratos para permanecer estável mesmo que a matriz mude de forma.
  permission: z.string().min(1),
});
export type Fact = z.infer<typeof factSchema>;

export const inferenceSchema = z.object({
  text: z.string().min(1).max(2000),
  confidence: z.enum(CONFIDENCE_LEVELS),
  based_on: z.array(z.string()).default([]),
});
export type Inference = z.infer<typeof inferenceSchema>;

export const unavailableItemSchema = z.object({
  domain: z.string().min(1),
  reason: z.enum(UNAVAILABLE_REASONS),
  message: z.string().min(1).max(500),
});
export type UnavailableItem = z.infer<typeof unavailableItemSchema>;

/**
 * FR-006: recomendação NUNCA é executável. `z.literal(false)` torna a
 * garantia verificável pelo PRÓPRIO schema — um gateway que tentasse devolver
 * `executable: true` reprovaria aqui, antes de qualquer rota existir para
 * disparar a mutação que a recomendação sugere.
 */
export const recommendationSchema = z.object({
  text: z.string().min(1).max(1000),
  rationale: z.string().min(1).max(1000),
  executable: z.literal(false),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

export const dataFreshnessSchema = z.object({
  oldest_observed_at: z.string().nullable(),
  stale_domains: z.array(z.string()).default([]),
});
export type DataFreshness = z.infer<typeof dataFreshnessSchema>;

export const copilotEnvelopeSchema = z.object({
  answer: z.string().min(1).max(8000),
  facts: z.array(factSchema).max(100).default([]),
  inferences: z.array(inferenceSchema).max(50).default([]),
  unavailable: z.array(unavailableItemSchema).max(50).default([]),
  sources: z.array(sourceRefSchema).max(100).default([]),
  recommendations: z.array(recommendationSchema).max(20).default([]),
  correlation_id: z.string().min(1),
  data_freshness: dataFreshnessSchema,
});
export type CopilotEnvelope = z.infer<typeof copilotEnvelopeSchema>;

/** Envelope malformado nunca é persistido nem devolvido (ADR-0026). */
export class EnvelopeInvalidoError extends Error {
  constructor(readonly issues: z.ZodIssue[]) {
    super(
      "envelope_invalido: a resposta montada pelo orquestrador não passou no " +
        "schema do envelope (ADR-0026) — abortada antes de persistir ou responder.",
    );
    this.name = "EnvelopeInvalidoError";
  }
}

export function parseEnvelope(input: unknown): CopilotEnvelope {
  const parsed = copilotEnvelopeSchema.safeParse(input);
  if (!parsed.success) throw new EnvelopeInvalidoError(parsed.error.issues);
  return parsed.data;
}
