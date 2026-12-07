import { describe, it, expect } from "vitest";
import { formaCanonica, payloadHash, normalizarData, VERSAO_CANONICA } from "@/lib/audit/canonical.js";

/**
 * T182/T186 · Forma canônica e hash (FR-021, ADR-0013).
 *
 * A forma canônica é o que dá sentido ao `payload_hash`: sem ela, dois worker
 * emitindo o MESMO evento com as chaves em ordem diferente produziriam hashes
 * diferentes, e a ingestão chamaria de adulteração o que é apenas serialização.
 */
const base = {
  action: "worker.identity_rejected",
  outcome: "negado",
  occurred_at: "2026-08-29T10:00:00.000Z",
  correlation_id: "c-1",
  params_masked: { reason: "impressao_divergente", subject_dn: "CN=w" },
};

describe("forma canônica", () => {
  it("ordem das chaves não altera o hash", () => {
    const invertido = {
      correlation_id: "c-1",
      outcome: "negado",
      occurred_at: "2026-08-29T10:00:00.000Z",
      action: "worker.identity_rejected",
      params_masked: { subject_dn: "CN=w", reason: "impressao_divergente" },
    };
    expect(payloadHash(invertido)).toBe(payloadHash(base));
  });

  it("fusos diferentes com o MESMO instante produzem o mesmo hash", () => {
    const outroFuso = { ...base, occurred_at: "2026-08-29T07:00:00.000-03:00" };
    expect(payloadHash(outroFuso)).toBe(payloadHash(base));
  });

  it("campo ausente e campo nulo são equivalentes", () => {
    expect(payloadHash({ ...base, target_id: null })).toBe(payloadHash(base));
  });

  it("alterar um único caractere do conteúdo altera o hash", () => {
    const adulterado = { ...base, params_masked: { ...base.params_masked, reason: "impressao_divergentE" } };
    expect(payloadHash(adulterado)).not.toBe(payloadHash(base));
  });

  it("campo fora da lista de permissão não entra na forma canônica", () => {
    const comSegredo = { ...base, params_masked: { ...base.params_masked, token: "nao-deveria-estar-aqui" } };
    expect(formaCanonica(comSegredo)).not.toContain("nao-deveria-estar-aqui");
    expect(payloadHash(comSegredo)).toBe(payloadHash(base));
  });

  it("data inválida é recusada em vez de virar hash silencioso", () => {
    expect(() => normalizarData("ontem")).toThrow(TypeError);
  });

  it("a versão canônica é declarada e vale 1", () => {
    expect(VERSAO_CANONICA).toBe(1);
  });

  it("o hash é hexadecimal de 64 caracteres", () => {
    expect(payloadHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });
});
