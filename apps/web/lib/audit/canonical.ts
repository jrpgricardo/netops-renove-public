import { createHash } from "node:crypto";
import { redact } from "./redact.js";

/**
 * T182 · Forma canônica e `payload_hash` (FR-021, ADR-0013).
 *
 * Decide se um `event_id` repetido é **reenvio** (202) ou **conflito de
 * integridade** (409). Sem uma forma canônica, a comparação dependeria de ordem
 * de chaves em JSON, formatação de data e espaço em branco — e dois envios do
 * mesmo evento divergiriam por acidente, transformando todo reenvio legítimo em
 * conflito.
 *
 * A DEFINIÇÃO VALE PARA OS DOIS LADOS, E É A MESMA. Worker (Python) e aplicação
 * (TypeScript) implementam a mesma canonicalização, e há teste de paridade
 * alimentando os dois com os mesmos vetores. Sem esse teste, uma divergência de
 * implementação faria todo reenvio virar conflito — o modo de falha mais
 * barulhento e mais confuso possível.
 */

/** Versão da forma canônica. Muda quando a definição abaixo mudar. */
export const VERSAO_CANONICA = 1;

/** O que entra no hash. `event_id` fica de fora: é a chave, não o conteúdo. */
export type EventoCanonicavel = {
  action: string;
  outcome: string;
  occurred_at: string;
  correlation_id?: string | null;
  target_type?: string | null;
  target_id?: string | null;
  params_masked?: Record<string, unknown>;
};

/**
 * Normaliza uma data para RFC 3339 com deslocamento `Z` e milissegundos.
 *
 * `2026-08-29T12:00:00+00:00`, `...T12:00:00Z` e `...T12:00:00.000Z` são o mesmo
 * instante escritos de três formas. Compará-las cruas faria o mesmo evento
 * divergir de si mesmo.
 */
export function normalizarData(valor: string): string {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) throw new TypeError("data inválida na forma canônica");
  return d.toISOString();
}

/**
 * Serializa em forma canônica: chaves ordenadas lexicograficamente em todos os
 * níveis, sem espaço insignificante, e **ausente equivalente a nulo** — omitir
 * um campo e enviá-lo como `null` são o mesmo fato, e tratá-los diferente
 * produziria conflito onde não há divergência.
 */
function serializar(valor: unknown): string {
  if (valor === null || valor === undefined) return "null";
  if (Array.isArray(valor)) return `[${valor.map(serializar).join(",")}]`;
  if (typeof valor === "object") {
    const entradas = Object.entries(valor as Record<string, unknown>)
      // Campo nulo ou ausente não entra: é o que torna as duas formas iguais.
      .filter(([, v]) => v !== null && v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${serializar(v)}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

/**
 * Monta a forma canônica do evento.
 *
 * A comparação acontece sobre **o que seria gravado**, não sobre o que chegou:
 * `params_masked` passa pela lista de permissão da ação antes de entrar. Um
 * campo que a trilha descartaria não pode decidir entre reenvio e conflito —
 * senão dois envios idênticos do ponto de vista da trilha seriam "diferentes".
 */
export function formaCanonica(evento: EventoCanonicavel): string {
  const params = evento.params_masked ?? {};
  // `redact` lança para ação não declarada; aqui isso é desejável: um evento de
  // ação desconhecida não deve ganhar hash estável antes de alguém declará-la.
  const permitidos = redact(evento.action, params);

  return serializar({
    action: evento.action,
    outcome: evento.outcome,
    occurred_at: normalizarData(evento.occurred_at),
    correlation_id: evento.correlation_id,
    target_type: evento.target_type,
    target_id: evento.target_id,
    params_masked: permitidos,
  });
}

/** SHA-256 da forma canônica, em hexadecimal minúsculo. */
export function payloadHash(evento: EventoCanonicavel): string {
  return createHash("sha256").update(formaCanonica(evento), "utf8").digest("hex");
}
