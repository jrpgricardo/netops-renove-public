import type { RedisClientType } from "redis";
import { obterClienteRedis } from "./client.js";

const PREFIXO_JTI = "jti:";
const TTL_JTI_SEG = 120;
const PENDENTE = "__pending__";
const POLL_MS = 100;
const POLL_TENTATIVAS = 50;

/** Payload canônico no Redis — alinhado ao worker (T426). */
export type PayloadResultadoJti = {
  verdict: string;
  duration_ms: number;
  sanitized_error: string | null;
  observed_fingerprint: string | null;
  observed_fingerprint_kind: string | null;
  discovery: Record<string, unknown> | null;
};

export type ResultadoJti = { status: "novo" } | { status: "replay"; resultado: string };

function serializarResultadoJti(resultado: PayloadResultadoJti | string): string {
  return typeof resultado === "string" ? resultado : JSON.stringify(resultado);
}

async function aguardarResultado(
  redis: RedisClientType,
  chave: string,
): Promise<string | null> {
  for (let i = 0; i < POLL_TENTATIVAS; i++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const existente = await redis.get(chave);
    if (existente && existente !== PENDENTE) return existente;
  }
  return null;
}

/** FR-031 · Consumo idempotente de jti via Redis. Falha fechada se indisponível. */
export async function consumirJti(
  jti: string,
  cliente?: RedisClientType | null,
): Promise<ResultadoJti> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) throw new Error("job_store_unavailable");

  const chave = `${PREFIXO_JTI}${jti}`;
  const existente = await redis.get(chave);
  if (existente && existente !== PENDENTE) {
    return { status: "replay", resultado: existente };
  }

  if (existente === PENDENTE) {
    const aguardado = await aguardarResultado(redis, chave);
    if (aguardado) return { status: "replay", resultado: aguardado };
    throw new Error("job_store_unavailable");
  }

  const marcado = await redis.set(chave, PENDENTE, { NX: true, EX: TTL_JTI_SEG });
  if (!marcado) {
    const recheck = await redis.get(chave);
    if (recheck && recheck !== PENDENTE) return { status: "replay", resultado: recheck };
    const aguardado = await aguardarResultado(redis, chave);
    if (aguardado) return { status: "replay", resultado: aguardado };
    throw new Error("job_store_unavailable");
  }
  return { status: "novo" };
}

export async function gravarResultadoJti(
  jti: string,
  resultado: PayloadResultadoJti | string,
  cliente?: RedisClientType | null,
): Promise<void> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) throw new Error("job_store_unavailable");
  await redis.set(`${PREFIXO_JTI}${jti}`, serializarResultadoJti(resultado), { EX: TTL_JTI_SEG });
}
