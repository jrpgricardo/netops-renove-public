import { STALE_WARNING_MS } from "./data-freshness.js";
import type { CopilotEnvelope, Recommendation, SourceRef, UnavailableReason } from "./envelope.js";

/** Formato consumido pelos componentes React do Copiloto (`components/copilot/types.ts`). */
export type EnvelopeUi = {
  answer: string;
  facts: Array<{ text: string; source: FonteUi | null }>;
  inferences: Array<{ text: string; confidence: "alta" | "media" | "baixa"; basedOn: FonteUi[] }>;
  unavailable: Array<{ domain: string; reason: MotivoIndisponivelUi; message: string }>;
  recommendations: string[];
  sources: FonteUi[];
  dataFreshness: FrescorDadosUi | null;
  correlationId: string;
};

export type FonteUi = {
  type: string;
  id: string;
  label: string;
  correlationId: string | null;
  observedAt: string;
};

export type FrescorDadosUi = {
  staleWarning: boolean;
  oldestObservedAt: string | null;
  staleDomains: string[];
};

export type MotivoIndisponivelUi =
  | "permissao"
  | "nao_encontrado"
  | "fora_de_escopo"
  | "politica"
  | "stale_data";

const ROTULO_FONTE: Readonly<Record<string, string>> = {
  device: "Dispositivo",
  validation_attempt: "Validação",
  validation: "Validação",
  validation_raw: "Saída bruta",
  discovery_result: "Descoberta",
  discovery: "Descoberta",
  alert: "Alerta",
  connector: "Conector",
  sync_run: "Sync",
  sync: "Sync",
  reconciliation_candidate: "Candidato",
  candidate: "Candidato",
  audit_event: "Auditoria",
  audit_summary: "Auditoria",
  config_diff: "Diff de configuração",
  automation_job: "Job de automação",
  incident: "Incidente",
  docs: "Documentação",
};

const MOTIVO_API_PARA_UI: Readonly<Record<UnavailableReason, MotivoIndisponivelUi>> = {
  permission_denied: "permissao",
  not_found: "nao_encontrado",
  stale_data: "stale_data",
  out_of_scope: "fora_de_escopo",
  policy: "politica",
};

function rotuloFonte(type: string, id: string): string {
  const prefixo = ROTULO_FONTE[type] ?? type;
  const curto = id.length > 8 ? `${id.slice(0, 8)}…` : id;
  return `${prefixo} ${curto}`;
}

function fonteDeRef(ref: SourceRef): FonteUi {
  return {
    type: ref.type,
    id: ref.id,
    label: rotuloFonte(ref.type, ref.id),
    correlationId: ref.correlationId,
    observedAt: ref.timestamp,
  };
}

function resolverBasedOn(
  refs: readonly string[],
  indiceFontes: Map<string, FonteUi>,
): FonteUi[] {
  const resolvidas: FonteUi[] = [];
  for (const ref of refs) {
    const existente = indiceFontes.get(ref);
    if (existente) {
      resolvidas.push(existente);
      continue;
    }
    const [tipo, id] = ref.includes(":") ? ref.split(":", 2) : ["", ref];
    if (!tipo || !id) continue;
    resolvidas.push({
      type: tipo,
      id,
      label: rotuloFonte(tipo, id),
      correlationId: null,
      observedAt: new Date(0).toISOString(),
    });
  }
  return resolvidas;
}

function textoRecomendacao(item: Recommendation | string): string {
  return typeof item === "string" ? item : item.text;
}

function calcularStaleWarning(frescor: CopilotEnvelope["data_freshness"]): boolean {
  if (frescor.stale_domains.length > 0) return true;
  if (!frescor.oldest_observed_at) return false;
  return Date.now() - new Date(frescor.oldest_observed_at).getTime() > STALE_WARNING_MS;
}

/** Converte envelope persistido/API (snake_case, ADR-0026) para o modelo da UI. */
export function toEnvelopeUi(envelope: CopilotEnvelope): EnvelopeUi {
  const sources = envelope.sources.map(fonteDeRef);
  const indiceFontes = new Map<string, FonteUi>();
  for (const f of sources) indiceFontes.set(`${f.type}:${f.id}`, f);
  for (const fato of envelope.facts) {
    const ui = fonteDeRef(fato.source);
    indiceFontes.set(`${ui.type}:${ui.id}`, ui);
  }

  return {
    answer: envelope.answer,
    facts: envelope.facts.map((f) => ({ text: f.text, source: fonteDeRef(f.source) })),
    inferences: envelope.inferences.map((inf) => ({
      text: inf.text,
      confidence: inf.confidence,
      basedOn: resolverBasedOn(inf.based_on, indiceFontes),
    })),
    unavailable: envelope.unavailable.map((u) => ({
      domain: u.domain,
      reason: MOTIVO_API_PARA_UI[u.reason],
      message: u.message,
    })),
    recommendations: envelope.recommendations.map(textoRecomendacao),
    sources,
    dataFreshness: {
      staleWarning: calcularStaleWarning(envelope.data_freshness),
      oldestObservedAt: envelope.data_freshness.oldest_observed_at,
      staleDomains: envelope.data_freshness.stale_domains,
    },
    correlationId: envelope.correlation_id,
  };
}

export type RespostaQueryUi = {
  conversationId: string;
  messageId: string;
  createdAt: string;
  envelope: EnvelopeUi;
};

/** Interpreta `POST /api/copilot/query` — envelope flat no topo ou aninhado. */
export function parseCopilotQueryResponse(body: unknown): RespostaQueryUi {
  const raw = body as Record<string, unknown>;
  const aninhado = raw.envelope as CopilotEnvelope | undefined;
  const envelopeRaw = (aninhado ?? raw) as CopilotEnvelope;

  const conversationId =
    (raw.conversationId as string | undefined) ??
    (raw.conversation_id as string | undefined) ??
    "";

  return {
    conversationId,
    messageId: (raw.messageId as string | undefined) ?? `msg-${Date.now()}`,
    createdAt: (raw.createdAt as string | undefined) ?? new Date().toISOString(),
    envelope: toEnvelopeUi(envelopeRaw),
  };
}
