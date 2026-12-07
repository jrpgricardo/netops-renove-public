import { randomBytes, randomUUID } from "node:crypto";

/**
 * UUID v7 conforme RFC 9562: 48 bits de milissegundos e o resto aleatório.
 *
 * Gêmeo de `uuid7()` em `apps/worker/netops_worker/ingest/emit.py`, e pela mesma
 * razão: o `event_id` é a chave de idempotência ponta a ponta (FR-021), e uma
 * chave ordenável no tempo não fragmenta o índice único da trilha.
 *
 * **Monotônico dentro do milissegundo.** O v7 puro só ordena ENTRE
 * milissegundos: dois alertas emitidos na mesma rajada sairiam em ordem
 * aleatória. Quando o relógio não avançou, o valor anterior é incrementado —
 * ordem estrita sem abrir mão da aleatoriedade entre milissegundos.
 */
let ultimo = 0n;

export function uuidV7(): string {
  const ms = BigInt(Date.now()) & ((1n << 48n) - 1n);
  let valor = (ms << 80n) | BigInt(`0x${randomBytes(10).toString("hex")}`);
  valor = (valor & ~(0xfn << 76n)) | (0x7n << 76n); // versão 7
  valor = (valor & ~(0b11n << 62n)) | (0b10n << 62n); // variante RFC 4122

  if (valor <= ultimo) {
    // Incrementar preserva versão e variante: os bits mexidos são os menos
    // significativos do campo aleatório.
    valor = ultimo + 1n;
  }
  ultimo = valor;

  const hex = valor.toString(16).padStart(32, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Só para o caso de alguém precisar de um id sem ordem — não usar em `event_id`. */
export const uuidAleatorio = randomUUID;
