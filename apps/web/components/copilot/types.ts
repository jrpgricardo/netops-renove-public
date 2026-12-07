/**
 * Tipos de UI do Copiloto (Incremento 4). Espelham o envelope estruturado
 * descrito em `specs/004-copiloto-consulta-diagnostico/data-model.md` e
 * `ux-spec.md` §2–§6 — não a forma de persistência (`copilot_message`).
 */

export const ROTULO_TIPO_FONTE: Readonly<Record<string, string>> = {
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
};

/** Rota interna existente para o link "Abrir <entidade>" (ux-spec §3). */
export const ROTA_POR_TIPO_FONTE: Readonly<Record<string, string>> = {
  device: "/dispositivos",
  validation_attempt: "/dispositivos",
  validation: "/dispositivos",
  validation_raw: "/dispositivos",
  discovery_result: "/dispositivos",
  discovery: "/dispositivos",
  alert: "/alertas",
  connector: "/conectores",
  sync_run: "/conectores",
  sync: "/conectores",
  reconciliation_candidate: "/dispositivos",
  candidate: "/dispositivos",
  audit_event: "/auditoria",
  audit_summary: "/auditoria",
};

export const ROTULO_DOMINIO: Readonly<Record<string, string>> = {
  device: "Dispositivo",
  validation: "Validação",
  validation_raw: "Saída bruta",
  discovery: "Descoberta",
  alert: "Alerta",
  connector: "Conector",
  sync: "Sincronização",
  candidate: "Candidato",
  audit_summary: "Auditoria",
};

export type FonteUi = {
  type: string;
  id: string;
  /** Rótulo descritivo para o link — nunca "clique aqui" (ux-spec §7). */
  label: string;
  correlationId: string | null;
  /** ISO 8601 — instante em que o dado foi observado/coletado. */
  observedAt: string;
};

export type ConfiancaInferencia = "alta" | "media" | "baixa";

export type FatoUi = { text: string; source: FonteUi | null };

export type InferenciaUi = {
  text: string;
  confidence: ConfiancaInferencia;
  basedOn: FonteUi[];
};

export type MotivoIndisponivel =
  | "permissao"
  | "nao_encontrado"
  | "fora_de_escopo"
  | "politica"
  | "stale_data";

export type IndisponivelUi = {
  domain: string;
  reason: MotivoIndisponivel;
  message: string;
};

export type FrescorDadosUi = {
  staleWarning: boolean;
  oldestObservedAt: string | null;
  staleDomains: string[];
};

export type EnvelopeUi = {
  answer: string;
  facts: FatoUi[];
  inferences: InferenciaUi[];
  unavailable: IndisponivelUi[];
  recommendations: string[];
  sources: FonteUi[];
  dataFreshness: FrescorDadosUi | null;
  correlationId: string;
};

export type PapelMensagem = "user" | "assistant" | "system";

export type MensagemUi = {
  id: string;
  role: PapelMensagem;
  content: string;
  envelope: EnvelopeUi | null;
  createdAt: string;
};

export type ConversaMetaUi = {
  id: string;
  title: string | null;
  updatedAt: string;
  createdAt: string;
};
