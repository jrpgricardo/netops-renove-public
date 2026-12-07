import type { RedisClientType } from "redis";
import { obterClienteRedis } from "@/lib/redis/client.js";
import { backoffMinutes, MAX_FAILED_ATTEMPTS } from "@/lib/auth/authenticate.js";

const PREFIXO = "ratelimit:device:";

export type EstadoRateLimit =
  | { ok: true }
  | { ok: false; retryAfterSec: number; attempts: number };

/** D11 · Rate limit por dispositivo — mesma curva do login. Falha fechada sem Redis. */
export async function verificarRateLimitDispositivo(
  deviceId: string,
  cliente?: RedisClientType | null,
): Promise<EstadoRateLimit> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) return { ok: false, retryAfterSec: 0, attempts: 0 };

  const chave = `${PREFIXO}${deviceId}`;
  const bruto = await redis.get(chave);
  const tentativas = bruto ? Number(bruto) : 0;
  if (tentativas < MAX_FAILED_ATTEMPTS) return { ok: true };

  const ttl = await redis.ttl(chave);
  const esperaMin = backoffMinutes(tentativas);
  if (esperaMin === 0) return { ok: true };

  const retryAfterSec = ttl > 0 ? ttl : esperaMin * 60;
  return { ok: false, retryAfterSec, attempts: tentativas };
}

export async function registrarTentativaDispositivo(
  deviceId: string,
  cliente?: RedisClientType | null,
): Promise<void> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) return;
  const chave = `${PREFIXO}${deviceId}`;
  const novo = await redis.incr(chave);
  const esperaMin = backoffMinutes(novo);
  if (esperaMin > 0) {
    await redis.expire(chave, esperaMin * 60);
  }
}

export async function limparRateLimitDispositivo(
  deviceId: string,
  cliente?: RedisClientType | null,
): Promise<void> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) return;
  await redis.del(`${PREFIXO}${deviceId}`);
}
