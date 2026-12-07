/**
 * T414 · Cliente Redis compartilhado (ADR-0006).
 *
 * Falha fechada: indisponível → operações de job recusadas, nunca execução sem garantia.
 */
import { createClient, type RedisClientType } from "redis";

let cliente: RedisClientType | null = null;
let conectando: Promise<RedisClientType> | null = null;

export type EstadoRedis = "disponivel" | "indisponivel" | "nao_configurado";

export function urlRedis(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.REDIS_URL?.trim() || null;
}

export async function obterClienteRedis(
  env: NodeJS.ProcessEnv = process.env,
): Promise<RedisClientType | null> {
  const url = urlRedis(env);
  if (!url) return null;
  if (cliente?.isOpen) return cliente;
  if (conectando) return conectando;

  conectando = (async () => {
    const c = createClient({
      url,
      socket: {
        connectTimeout: 2_000,
        reconnectStrategy: () => false,
      },
    });
    c.on("error", () => {
      /* erro de conexão tratado em ping/disponibilidade */
    });
    await c.connect();
    cliente = c;
    return cliente;
  })();

  try {
    return await conectando;
  } finally {
    conectando = null;
  }
}

export async function estadoRedis(env: NodeJS.ProcessEnv = process.env): Promise<EstadoRedis> {
  if (!urlRedis(env)) return "nao_configurado";
  try {
    const c = await obterClienteRedis(env);
    if (!c) return "indisponivel";
    const pong = await c.ping();
    return pong === "PONG" ? "disponivel" : "indisponivel";
  } catch {
    return "indisponivel";
  }
}

/** Encerra conexão — testes e shutdown. */
export async function fecharRedis(): Promise<void> {
  if (cliente?.isOpen) await cliente.quit();
  cliente = null;
}
