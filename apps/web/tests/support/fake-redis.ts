import type { RedisClientType } from "redis";

/** Redis em memória para testes de integração — sem servidor externo. */
export function criarRedisFalso(): RedisClientType {
  const store = new Map<string, { value: string; expiresAt: number }>();

  const now = () => Date.now();
  const purge = (k: string) => {
    const e = store.get(k);
    if (e && e.expiresAt <= now()) store.delete(k);
  };

  return {
    isOpen: true,
    get: (k: string) => {
      purge(k);
      return Promise.resolve(store.get(k)?.value ?? null);
    },
    set: (k: string, v: string, opts?: { NX?: boolean; EX?: number; PX?: number }) => {
      purge(k);
      if (opts?.NX && store.has(k)) return Promise.resolve(null);
      const ttlMs = opts?.PX ?? (opts?.EX ? opts.EX * 1000 : 120_000);
      store.set(k, { value: v, expiresAt: now() + ttlMs });
      return Promise.resolve("OK" as const);
    },
    del: (...keys: string[]) => {
      let n = 0;
      for (const k of keys) {
        if (store.delete(k)) n++;
      }
      return Promise.resolve(n);
    },
    incr: (k: string) => {
      purge(k);
      const cur = Number(store.get(k)?.value ?? 0) + 1;
      store.set(k, { value: String(cur), expiresAt: now() + 3600_000 });
      return Promise.resolve(cur);
    },
    expire: (k: string, sec: number) => {
      const e = store.get(k);
      if (!e) return Promise.resolve(false);
      e.expiresAt = now() + sec * 1000;
      return Promise.resolve(true);
    },
    ttl: (k: string) => {
      purge(k);
      const e = store.get(k);
      if (!e) return Promise.resolve(-2);
      return Promise.resolve(Math.max(0, Math.floor((e.expiresAt - now()) / 1000)));
    },
    ping: () => Promise.resolve("PONG"),
    quit: () => Promise.resolve(undefined),
    connect: () => Promise.resolve(undefined as never),
    on: () => undefined as never,
  } as unknown as RedisClientType;
}
