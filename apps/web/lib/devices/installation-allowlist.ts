/**
 * T428 · Guarda 7 da ADR-0019 — allowlist estática de instalação (camada 1, ADR-0020).
 *
 * Separada da allowlist de tenant: esta responde se o pacote pode SAIR desta
 * bridge para o destino, independentemente do que o tenant autorizou.
 */

export type RecusaInstalacao =
  | "allowlist_vazia"
  | "host_fora_da_allowlist";

export type VereditoInstalacao =
  | { ok: true; host: string }
  | { ok: false; motivo: RecusaInstalacao };

export function lerAllowlistDeInstalacao(
  env: Partial<Record<string, string>> = process.env,
): string[] {
  return (env.DEVICE_INSTALLATION_ALLOWLIST ?? env.CONNECTOR_ALLOWLIST ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/** Casa host exato ou sufixo com ponto inicial — mesma regra dos conectores. */
export function validarDestinoDeInstalacao(
  host: string,
  allowlist: string[] = lerAllowlistDeInstalacao(),
): VereditoInstalacao {
  if (allowlist.length === 0) return { ok: false, motivo: "allowlist_vazia" };
  const h = host.toLowerCase();
  const permitido = allowlist.some(
    (entrada) => h === entrada || (entrada.startsWith(".") && h.endsWith(entrada)),
  );
  return permitido ? { ok: true, host: h } : { ok: false, motivo: "host_fora_da_allowlist" };
}
