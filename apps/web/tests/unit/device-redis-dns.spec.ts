import { describe, it, expect, vi } from "vitest";
import { resolverEnderecosFixos } from "@/lib/devices/dns-fix.js";
import { rotuloVeredito } from "@/lib/devices/verdicts.js";
import {
  verificarRateLimitDispositivo,
  registrarTentativaDispositivo,
  limparRateLimitDispositivo,
} from "@/lib/devices/rate-limit.js";
import { criarRedisFalso } from "../support/fake-redis.js";
import { consumirJti, gravarResultadoJti } from "@/lib/redis/jti.js";
import { adquirirLockDispositivo, liberarLockDispositivo } from "@/lib/redis/device-lock.js";
import { MAX_FAILED_ATTEMPTS } from "@/lib/auth/authenticate.js";

vi.mock("node:dns/promises", () => ({
  resolve4: vi.fn(),
}));

import { resolve4 } from "node:dns/promises";

describe("dns-fix", () => {
  it("IP literal não resolve DNS", async () => {
    const r = await resolverEnderecosFixos("10.1.2.3");
    expect(r).toEqual({ addresses: ["10.1.2.3"], failed: false });
  });

  it("hostname resolve lista", async () => {
    vi.mocked(resolve4).mockResolvedValueOnce(["10.0.0.1", "10.0.0.2"] as never);
    const r = await resolverEnderecosFixos("sw.lab");
    expect(r.failed).toBe(false);
    expect(r.addresses).toEqual(["10.0.0.1", "10.0.0.2"]);
  });

  it("falha de DNS marca failed", async () => {
    vi.mocked(resolve4).mockRejectedValueOnce(new Error("ENOTFOUND"));
    const r = await resolverEnderecosFixos("inexistente.lab");
    expect(r).toEqual({ addresses: [], failed: true });
  });

  it("lista vazia marca failed", async () => {
    vi.mocked(resolve4).mockResolvedValueOnce([] as never);
    const r = await resolverEnderecosFixos("vazio.lab");
    expect(r.failed).toBe(true);
  });
});

describe("verdicts", () => {
  it("rótulo conhecido e desconhecido", () => {
    expect(rotuloVeredito("success")).toContain("validada");
    expect(rotuloVeredito("desconhecido-xyz")).toBe("desconhecido-xyz");
  });
});

describe("rate-limit dispositivo", () => {
  it("permite abaixo do máximo e bloqueia depois", async () => {
    const redis = criarRedisFalso();
    const id = "dev-1";
    expect(await verificarRateLimitDispositivo(id, redis)).toEqual({ ok: true });
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await registrarTentativaDispositivo(id, redis);
    }
    const bloq = await verificarRateLimitDispositivo(id, redis);
    expect(bloq.ok).toBe(false);
    await limparRateLimitDispositivo(id, redis);
    expect(await verificarRateLimitDispositivo(id, redis)).toEqual({ ok: true });
  });

  it("sem redis falha fechada na verificação", async () => {
    const r = await verificarRateLimitDispositivo("x", null);
    expect(r.ok).toBe(false);
  });
});

describe("redis jti e lock", () => {
  it("jti novo, replay e pending aguarda resultado", async () => {
    vi.useFakeTimers();
    const redis = criarRedisFalso();
    const a = await consumirJti("j1", redis);
    expect(a.status).toBe("novo");
    await gravarResultadoJti("j1", JSON.stringify({ verdict: "success" }), redis);
    const b = await consumirJti("j1", redis);
    expect(b.status).toBe("replay");

    await redis.set("jti:pend", "__pending__", { EX: 60 });
    const prom = consumirJti("pend", redis);
    await vi.advanceTimersByTimeAsync(150);
    await redis.set("jti:pend", JSON.stringify({ verdict: "timeout" }), { EX: 60 });
    await vi.advanceTimersByTimeAsync(150);
    const c = await prom;
    expect(c.status).toBe("replay");
    vi.useRealTimers();
  });

  it("jti sem redis falha fechada", async () => {
    await expect(consumirJti("x", null)).rejects.toThrow("job_store_unavailable");
    await expect(gravarResultadoJti("x", { verdict: "success", duration_ms: 1, sanitized_error: null, observed_fingerprint: null, observed_fingerprint_kind: null, discovery: null }, null)).rejects.toThrow("job_store_unavailable");
  });

  it("gravar resultado como objeto serializa JSON", async () => {
    const redis = criarRedisFalso();
    await gravarResultadoJti("obj", {
      verdict: "auth_failure",
      duration_ms: 42,
      sanitized_error: null,
      observed_fingerprint: "fp",
      observed_fingerprint_kind: "ssh",
      discovery: null,
    }, redis);
    const raw = await redis.get("jti:obj");
    expect(raw).toContain("auth_failure");
  });

  it("corrida NX falha aguarda replay", async () => {
    vi.useFakeTimers();
    const redis = criarRedisFalso();
    await redis.set("jti:race", "__pending__", { EX: 60 });
    const prom = consumirJti("race", redis);
    await vi.advanceTimersByTimeAsync(150);
    await redis.set("jti:race", JSON.stringify({ verdict: "success" }), { EX: 60 });
    await vi.advanceTimersByTimeAsync(150);
    const r = await prom;
    expect(r.status).toBe("replay");
    vi.useRealTimers();
  });

  it("lock exclusivo", async () => {
    const redis = criarRedisFalso();
    expect(await adquirirLockDispositivo("d1", 5000, redis)).toBe(true);
    expect(await adquirirLockDispositivo("d1", 5000, redis)).toBe(false);
    await liberarLockDispositivo("d1", redis);
    expect(await adquirirLockDispositivo("d1", 5000, redis)).toBe(true);
  });
});
