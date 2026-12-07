import { describe, it, expect, afterEach } from "vitest";
import { urlRedis, estadoRedis, fecharRedis } from "@/lib/redis/client.js";

describe("cliente Redis", () => {
  const semRedis: NodeJS.ProcessEnv = { ...process.env };
  delete semRedis.REDIS_URL;

  afterEach(async () => {
    await fecharRedis();
  });

  it("sem REDIS_URL reporta nao_configurado", async () => {
    expect(await estadoRedis(semRedis)).toBe("nao_configurado");
    expect(urlRedis(semRedis)).toBeNull();
  });

  it("URL inválida reporta indisponivel", async () => {
    const env = { ...process.env, REDIS_URL: "redis://127.0.0.1:1" } as NodeJS.ProcessEnv;
    expect(await estadoRedis(env)).toBe("indisponivel");
  }, 10_000);
});
