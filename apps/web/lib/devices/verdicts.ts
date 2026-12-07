/**
 * ADR-0021 · Onze categorias de veredito + estados auxiliares de job.
 */

export const VEREDITOS = [
  "success",
  "target_out_of_range",
  "unreachable",
  "protocol_unavailable",
  "tls_or_cert_error",
  "auth_failure",
  "insufficient_authorization",
  "method_incompatible",
  "credential_version_unavailable",
  "host_identity_untrusted",
  "timeout",
  "interrupted",
  "host_identity_pending",
] as const;

export type Veredito = (typeof VEREDITOS)[number];

/** Onze categorias acionáveis de FR-013 excluindo success e interrupted (ADR-0021, D10). */
export const VEREDITOS_FALHA_ACIONAVEL = [
  "target_out_of_range",
  "unreachable",
  "protocol_unavailable",
  "tls_or_cert_error",
  "auth_failure",
  "insufficient_authorization",
  "method_incompatible",
  "credential_version_unavailable",
  "host_identity_untrusted",
  "timeout",
] as const;

export type VereditoFalhaAcionavel = (typeof VEREDITOS_FALHA_ACIONAVEL)[number];

export const ROTULO_VEREDITO: Readonly<Record<Veredito, string>> = {
  success: "Conectividade validada",
  target_out_of_range: "Fora da faixa autorizada",
  unreachable: "Inalcançável",
  protocol_unavailable: "Protocolo indisponível",
  tls_or_cert_error: "Erro de TLS ou certificado",
  auth_failure: "Falha de autenticação",
  insufficient_authorization: "Autorização insuficiente",
  method_incompatible: "Método incompatível",
  credential_version_unavailable: "Versão de credencial indisponível",
  host_identity_untrusted: "Identidade do equipamento não confiável",
  timeout: "Tempo limite excedido",
  interrupted: "Interrompido",
  host_identity_pending: "Identidade aguardando confirmação",
};

export function rotuloVeredito(v: string): string {
  return ROTULO_VEREDITO[v as Veredito] ?? v;
}
