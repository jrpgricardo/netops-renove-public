import { describe, it, expect } from "vitest";
import { criarRedisFalso } from "../support/fake-redis.js";
import {
  consumirJti,
  gravarResultadoJti,
  type PayloadResultadoJti,
} from "@/lib/redis/jti.js";

describe("jti duas réplicas (T471)", () => {
  it("dois clientes paralelos — um executa, outro replay", async () => {
    const redis = criarRedisFalso();
    const jti = "replica-paralela";
    const payload: PayloadResultadoJti = {
      verdict: "success",
      duration_ms: 12,
      sanitized_error: null,
      observed_fingerprint: "abc",
      observed_fingerprint_kind: "ssh",
      discovery: null,
    };

    const resultados = await Promise.all([
      (async () => {
        const r = await consumirJti(jti, redis);
        if (r.status === "novo") {
          await gravarResultadoJti(jti, payload, redis);
          return "executou" as const;
        }
        return "replay" as const;
      })(),
      (async () => {
        await new Promise((r) => setTimeout(r, 5));
        const r = await consumirJti(jti, redis);
        if (r.status === "novo") {
          await gravarResultadoJti(jti, payload, redis);
          return "executou" as const;
        }
        return "replay" as const;
      })(),
    ]);

    expect(resultados.filter((x) => x === "executou")).toHaveLength(1);
    expect(resultados.filter((x) => x === "replay")).toHaveLength(1);
    const armazenado = await redis.get(`jti:${jti}`);
    expect(armazenado).toContain('"verdict":"success"');
  });
});

describe("jti formato canônico (T426)", () => {
  it("gravar usa snake_case compatível com worker", async () => {
    const redis = criarRedisFalso();
    await gravarResultadoJti(
      "fmt",
      {
        verdict: "auth_failure",
        duration_ms: 3,
        sanitized_error: null,
        observed_fingerprint: null,
        observed_fingerprint_kind: null,
        discovery: null,
      },
      redis,
    );
    const raw = await redis.get("jti:fmt");
    expect(raw).toContain("duration_ms");
    expect(raw).not.toContain("durationMs");
  });
});
