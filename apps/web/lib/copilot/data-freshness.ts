import type { ConfidenceLevel } from "./envelope.js";

/**
 * T638 · Frescor dos dados do Copiloto (FR-014–FR-016, decisão PM 2026-09-02).
 *
 * Dois limiares, e só dois. Acima de 24 h o dado ainda é citável, mas com
 * cautela — nenhuma inferência baseada nele passa de confiança `media`. Acima
 * de 7 dias ele deixa de sustentar CONCLUSÃO operacional: o fato pode
 * continuar aparecendo, rotulado como histórico (FR-016), mas o domínio entra
 * em `unavailable[]` com `stale_data` para quem pediria um diagnóstico agora.
 */

export const STALE_WARNING_MS = 24 * 60 * 60 * 1000;
export const UNAVAILABLE_MS = 7 * 24 * 60 * 60 * 1000;

export const FRESHNESS_LABELS = ["fresh", "stale_warning", "unavailable"] as const;
export type FreshnessLabel = (typeof FRESHNESS_LABELS)[number];

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function classifyFreshness(
  observedAt: Date | string,
  now: Date | string = new Date(),
): FreshnessLabel {
  const age = asDate(now).getTime() - asDate(observedAt).getTime();
  if (age > UNAVAILABLE_MS) return "unavailable";
  if (age > STALE_WARNING_MS) return "stale_warning";
  return "fresh";
}

/** FR-015: acima de 24h, nenhuma inferência passa de confiança média. */
export function maxConfidenceForFreshness(freshness: FreshnessLabel): ConfidenceLevel {
  return freshness === "fresh" ? "alta" : "media";
}

export type FreshnessInput = { domain: string; observedAt: Date | string };

/** Agrega o pacote de fontes num único `data_freshness` (FR-014). */
export function buildDataFreshness(
  inputs: readonly FreshnessInput[],
  now: Date | string = new Date(),
): { oldest_observed_at: string | null; stale_domains: string[] } {
  if (inputs.length === 0) return { oldest_observed_at: null, stale_domains: [] };

  let oldest = asDate(inputs[0]!.observedAt);
  const staleDomains = new Set<string>();
  for (const input of inputs) {
    const at = asDate(input.observedAt);
    if (at < oldest) oldest = at;
    if (classifyFreshness(at, now) !== "fresh") staleDomains.add(input.domain);
  }
  return { oldest_observed_at: oldest.toISOString(), stale_domains: [...staleDomains].sort() };
}
