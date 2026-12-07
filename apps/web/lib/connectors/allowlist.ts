/**
 * T323 · Allowlist de destino de conector (guarda 6 da ADR-0016).
 *
 * **Separada da allowlist de webhook**, e não um reuso dela. As duas parecem a
 * mesma coisa e não são: o webhook é para onde a plataforma **envia** um aviso;
 * o conector é para onde ela **envia a credencial do cliente**. Misturar as
 * listas faria acrescentar um destino de notificação abrir, sem que ninguém
 * percebesse, um destino para o qual segredo pode viajar.
 *
 * **Falha fechada**: lista vazia ou ausente significa que nenhum destino é
 * aceito. O contrário — "sem lista, tudo liberado" — transformaria esquecer de
 * configurar em permitir tudo, no exato ponto em que o valor de uma credencial
 * atravessa a fronteira.
 */

export type RecusaDeDestino =
  | "allowlist_vazia"
  | "url_malformada"
  | "esquema_nao_https"
  | "host_fora_da_allowlist";

export type VereditoDeDestino =
  | { ok: true; host: string }
  | { ok: false; motivo: RecusaDeDestino };

export function lerAllowlistDeConector(
  env: Partial<Record<string, string>> = process.env,
): string[] {
  return (env.CONNECTOR_ALLOWLIST ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Casa por host EXATO ou por sufixo declarado com ponto inicial
 * (`.cliente.exemplo`). Comparar com `includes` aceitaria
 * `cliente.exemplo.atacante.net` — a brecha que parece detalhe até alguém usá-la.
 */
export function validarDestinoDeConector(
  baseUrl: string,
  allowlist: string[] = lerAllowlistDeConector(),
): VereditoDeDestino {
  if (allowlist.length === 0) return { ok: false, motivo: "allowlist_vazia" };

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return { ok: false, motivo: "url_malformada" };
  }
  if (url.protocol !== "https:") return { ok: false, motivo: "esquema_nao_https" };

  const host = url.hostname.toLowerCase();
  const permitido = allowlist.some(
    (entrada) => host === entrada || (entrada.startsWith(".") && host.endsWith(entrada)),
  );
  return permitido ? { ok: true, host } : { ok: false, motivo: "host_fora_da_allowlist" };
}
