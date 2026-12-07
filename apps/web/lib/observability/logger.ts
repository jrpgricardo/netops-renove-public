import { ALLOWED_FIELDS } from "../audit/redact.js";

/**
 * T018 · Log estruturado sem segredos (FR-036, FR-037, SR-002).
 *
 * A redação é aplicada aqui e no handler de exceção — não apenas na resposta.
 * Sanitizar só a resposta protege só a tela: o valor continua em claro no log
 * de transporte, na retentativa e no rastro de exceção, que é justamente onde
 * ninguém olha até precisar.
 */
const SENSITIVE_KEY = /(pass|secret|token|key|credential|authorization|cookie|bao_)/i;

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogFields = Record<string, unknown> & { correlationId?: string };

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[profundo]";
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? "[redigido]" : scrub(v, depth + 1);
  }
  return out;
}

function emit(level: LogLevel, message: string, fields: LogFields = {}): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    message,
    ...(scrub(fields) as Record<string, unknown>),
  });
  process.stdout.write(line + "\n");
}

export const log = {
  debug: (m: string, f?: LogFields) => emit("debug", m, f),
  info: (m: string, f?: LogFields) => emit("info", m, f),
  warn: (m: string, f?: LogFields) => emit("warn", m, f),
  /** Rastro de exceção também passa pela redação — é onde o segredo escapa. */
  error: (m: string, err?: unknown, f?: LogFields) =>
    emit("error", m, { ...f, error: scrub(err) }),
};

/** Ações auditáveis conhecidas, para o teste de contrato cruzar com a matriz. */
export const AUDITABLE_ACTIONS = Object.keys(ALLOWED_FIELDS);
