/**
 * Integração ITSM (push de ticket) — opcional e desligada por padrão.
 * `ticket_ref` no incidente continua sendo referência manual; push só com
 * `NETOPS_ITSM_ENABLED=true` e adaptador futuro.
 */

export function itsmPushHabilitado(): boolean {
  const v = (process.env.NETOPS_ITSM_ENABLED ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

/** Mensagem de UI: nunca promete push enquanto o flag estiver off. */
export function rotuloCampoTicketItsm(): string {
  return itsmPushHabilitado()
    ? "Referência ITSM (push habilitado nesta instalação)"
    : "Referência ITSM (somente registro local — push desligado)";
}
