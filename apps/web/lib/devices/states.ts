/**
 * ADR-0021 · Estados de validação e rótulos UX (FR-009, CHK022).
 *
 * `not_validated` e `validation_required` MUST ser distinguíveis sem treinamento:
 * rótulos, ações sugeridas e ordenação diferentes.
 */

export const ESTADOS_VALIDACAO = [
  "not_validated",
  "validation_required",
  "validating",
  "validated",
  "stale",
] as const;
export type EstadoValidacao = (typeof ESTADOS_VALIDACAO)[number];

export const ROTULO_ESTADO: Readonly<Record<EstadoValidacao, string>> = {
  not_validated: "Não validado",
  validation_required: "Validação necessária",
  validating: "Validando…",
  validated: "Validado",
  stale: "Resultado obsoleto",
};

export const ACAO_SUGERIDA: Readonly<Record<EstadoValidacao, string>> = {
  not_validated: "Disparar a primeira validação de conectividade.",
  validation_required: "Credencial ou vínculo mudou — validar de novo antes de confiar.",
  validating: "Aguardar conclusão da validação em andamento.",
  validated: "Conectividade comprovada; revisar descoberta se necessário.",
  stale: "Última validação excedeu o limite de frescor — validar novamente.",
};

/** Ordenação na listagem: o que exige ação primeiro. */
export const PRIORIDADE_ESTADO: Readonly<Record<EstadoValidacao, number>> = {
  validation_required: 0,
  stale: 1,
  not_validated: 2,
  validating: 3,
  validated: 4,
};

export function rotuloEstado(estado: string): string {
  return ROTULO_ESTADO[estado as EstadoValidacao] ?? estado;
}

export function acaoSugerida(estado: string): string {
  return ACAO_SUGERIDA[estado as EstadoValidacao] ?? "Consultar suporte.";
}
