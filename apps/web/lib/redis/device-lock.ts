import type { RedisClientType } from "redis";
import { obterClienteRedis } from "./client.js";

const PREFIXO = "lock:device:";

/** T427 · Lock por dispositivo — validação simultânea recusada. */
export async function adquirirLockDispositivo(
  deviceId: string,
  ttlMs: number,
  cliente?: RedisClientType | null,
): Promise<boolean> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) throw new Error("job_store_unavailable");
  const ok = await redis.set(`${PREFIXO}${deviceId}`, "1", { NX: true, PX: ttlMs });
  return ok === "OK";
}

export async function liberarLockDispositivo(
  deviceId: string,
  cliente?: RedisClientType | null,
): Promise<void> {
  const redis = cliente ?? (await obterClienteRedis());
  if (!redis) return;
  await redis.del(`${PREFIXO}${deviceId}`);
}
