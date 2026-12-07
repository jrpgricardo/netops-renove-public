import { randomUUID } from "node:crypto";

/**
 * T017 · Identificador de correlação (FR-037).
 *
 * UUID versão 7: ordenável por tempo, o que torna a trilha legível em ordem de
 * acontecimento sem depender do relógio de quem consulta.
 *
 * Requisição sem identificador recebe um gerado, e o FATO é registrado — sem
 * isso, um cliente que nunca propaga correlação passaria despercebido, e a
 * cadeia de eventos apareceria fragmentada sem explicação.
 */
export const CORRELATION_HEADER = "x-correlation-id";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function uuidV7(): string {
  const ms = BigInt(Date.now());
  const b = Buffer.from(randomUUID().replace(/-/g, ""), "hex");
  b.writeUIntBE(Number(ms >> 16n), 0, 4);
  b.writeUIntBE(Number(ms & 0xffffn), 4, 2);
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function isValid(id: string): boolean {
  return UUID_V7.test(id);
}

export type Correlation = { id: string; generated: boolean };

export function resolveCorrelation(incoming: string | null | undefined): Correlation {
  if (incoming && isValid(incoming)) return { id: incoming, generated: false };
  return { id: uuidV7(), generated: true };
}
