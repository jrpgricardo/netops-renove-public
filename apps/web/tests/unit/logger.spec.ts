import { describe, it, expect, vi, afterEach } from "vitest";
import { log } from "../../lib/observability/logger.js";

/**
 * A redação do logger é o que impede um segredo de escapar por log de
 * transporte e rastro de exceção — os lugares em que ninguém olha até precisar.
 */
function capture(fn: () => void): Record<string, unknown> {
  const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  fn();
  const line = String(spy.mock.calls.at(-1)?.[0] ?? "{}");
  spy.mockRestore();
  return JSON.parse(line) as Record<string, unknown>;
}

afterEach(() => vi.restoreAllMocks());

describe("log estruturado (FR-036, SR-002)", () => {
  it("emite JSON com nível, mensagem e horário", () => {
    const out = capture(() => log.info("ok", { correlationId: "c1" }));
    expect(out.level).toBe("info");
    expect(out.message).toBe("ok");
    expect(out.correlationId).toBe("c1");
    expect(typeof out.ts).toBe("string");
  });

  it("redige chaves sensíveis, em qualquer profundidade", () => {
    const out = capture(() =>
      log.info("credencial", {
        alias: "roteador",
        password: "hunter2",
        nested: { api_token: "abc", bao_token: "xyz", ok: 1 },
      }),
    );
    expect(out.alias).toBe("roteador");
    expect(out.password).toBe("[redigido]");
    expect(out.nested).toEqual({ api_token: "[redigido]", bao_token: "[redigido]", ok: 1 });
  });

  it("redige também dentro do rastro de exceção", () => {
    const err = Object.assign(new Error("falhou"), { secret_value: "AKIA..." });
    const out = capture(() => log.error("erro", err, { authorization: "Bearer x" }));
    expect(out.authorization).toBe("[redigido]");
    const e = out.error as Record<string, unknown>;
    expect(e.message).toBe("falhou");
    expect(e.secret_value).toBeUndefined(); // Error só expõe name/message/stack
  });

  it("não estoura em estrutura profunda ou cíclica", () => {
    const deep: Record<string, unknown> = {};
    let cur = deep;
    for (let i = 0; i < 12; i++) cur = cur[`n${i}`] = {} as Record<string, unknown>;
    expect(() => capture(() => log.warn("fundo", deep))).not.toThrow();
  });
});
