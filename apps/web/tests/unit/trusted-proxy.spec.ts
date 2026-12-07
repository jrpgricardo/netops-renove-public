import { describe, it, expect, afterEach } from "vitest";
import {
  trustedProxies,
  resolveOrigin,
  consume,
  resetLimits,
  LIMITS,
  loginRateLimit,
} from "../../lib/auth/origin.js";


/**
 * T028 · Origem confiável atrás de proxy (SR-010, SR-011).
 *
 * Sem a distinção, o limite de requisições vira decoração numa instalação atrás
 * de proxy reverso: ou todo mundo compartilha o IP do proxy, ou qualquer cliente
 * forja o cabeçalho e escapa do limite escolhendo um IP novo por tentativa.
 */
describe("origem confiável (SR-011)", () => {
  it("a origem é o endereço do socket quando quem encaminhou não é confiável", () => {
    expect(resolveOrigin("203.0.113.9", "10.0.0.1", [])).toBe("203.0.113.9");
  });

  it("cabeçalho vindo de proxy NÃO declarado é ignorado", () => {
    expect(resolveOrigin("203.0.113.9", "10.0.0.1", ["10.0.0.99"])).toBe("203.0.113.9");
  });

  it("cabeçalho vindo de proxy declarado vale, e o primeiro é o cliente", () => {
    expect(resolveOrigin("10.0.0.1", "203.0.113.7, 10.0.0.2", ["10.0.0.1"])).toBe("203.0.113.7");
  });

  it("proxy declarado sem cabeçalho cai no endereço do socket", () => {
    expect(resolveOrigin("10.0.0.1", null, ["10.0.0.1"])).toBe("10.0.0.1");
    expect(resolveOrigin("10.0.0.1", "   ", ["10.0.0.1"])).toBe("10.0.0.1");
  });

  it("lê TRUSTED_PROXIES do ambiente, vazia por padrão", () => {
    expect(trustedProxies({})).toEqual([]);
    expect(trustedProxies({ TRUSTED_PROXIES: " 10.0.0.1 , 10.0.0.2 " })).toEqual([
      "10.0.0.1",
      "10.0.0.2",
    ]);
  });
});

describe("limite de requisições (SR-010)", () => {
  afterEach(() => resetLimits());

  it("recusa na N+1ª tentativa dentro da janela", () => {
    for (let i = 0; i < LIMITS.login.limit; i++) {
      expect(consume("orig-x", LIMITS.login), `tentativa ${i + 1}`).toBe(true);
    }
    expect(consume("orig-x", LIMITS.login)).toBe(false);
  });

  it("origens diferentes têm contadores independentes", () => {
    expect(consume("orig-a", LIMITS.login)).toBe(true);
    expect(consume("orig-b", LIMITS.login)).toBe(true);
  });

  it("recupera fora da janela — e o login usa janela própria, não a autenticada", () => {
    const agora = Date.now();
    expect(consume("k", LIMITS.login, agora)).toBe(true);
    expect(consume("k", LIMITS.login, agora + LIMITS.login.windowMs + 1)).toBe(true);
  });

  it("NETOPS_E2E_LOGIN_RATE_LIMIT eleva o piso só com inteiro válido ≥ default", () => {
    expect(loginRateLimit({})).toEqual(LIMITS.login);
    expect(loginRateLimit({ NETOPS_E2E_LOGIN_RATE_LIMIT: "9" })).toEqual(LIMITS.login);
    expect(loginRateLimit({ NETOPS_E2E_LOGIN_RATE_LIMIT: "abc" })).toEqual(LIMITS.login);
    expect(loginRateLimit({ NETOPS_E2E_LOGIN_RATE_LIMIT: "500" })).toEqual({
      limit: 500,
      windowMs: LIMITS.login.windowMs,
    });
  });
});
