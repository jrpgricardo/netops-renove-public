/**
 * T166/T172 · Allowlist de destino de webhook (FR-043, ADR-0011).
 *
 * O webhook é a **primeira saída de rede iniciada pela plataforma**, e isso
 * merece ser dito em voz alta: um webhook apontado para qualquer host é
 * exfiltração com outro nome.
 *
 * A allowlist é configuração de **INSTALAÇÃO**, não de tenant — um cliente não
 * escolhe sozinho para onde a plataforma pode falar. Vem de
 * `WEBHOOK_ALLOWLIST`, uma lista de hosts separada por vírgula.
 *
 * **Falha fechada**: lista vazia ou ausente significa que nenhum destino é
 * aceito. O contrário — "sem lista, tudo liberado" — transformaria esquecer de
 * configurar em permitir tudo, que é o pior padrão possível para uma fronteira
 * de saída.
 */

export type Recusa =
  | "esquema_nao_https"
  | "host_fora_da_allowlist"
  | "url_malformada"
  | "allowlist_vazia";

export type Veredito = { ok: true; host: string } | { ok: false; motivo: Recusa };

/** Lê a allowlist do ambiente. Hosts, nunca URLs completas. */
export function lerAllowlist(env: Partial<Record<string, string>> = process.env): string[] {
  return (env.WEBHOOK_ALLOWLIST ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Valida o destino contra o esquema e a allowlist.
 *
 * A comparação é por host EXATO ou por sufixo de domínio declarado com ponto
 * inicial (`.exemplo.com`). Casar por `includes` aceitaria
 * `exemplo.com.atacante.net` — o tipo de brecha que parece detalhe até alguém
 * usá-la.
 */
export function validarDestino(url: string, allowlist: string[]): Veredito {
  if (allowlist.length === 0) return { ok: false, motivo: "allowlist_vazia" };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, motivo: "url_malformada" };
  }

  // HTTPS obrigatório: um alerta em texto claro na rede do cliente diz a quem
  // escuta qual componente caiu e quando.
  if (parsed.protocol !== "https:") return { ok: false, motivo: "esquema_nao_https" };

  const host = parsed.hostname.toLowerCase();
  const permitido = allowlist.some(
    (entrada) => host === entrada || (entrada.startsWith(".") && host.endsWith(entrada)),
  );

  return permitido ? { ok: true, host } : { ok: false, motivo: "host_fora_da_allowlist" };
}
