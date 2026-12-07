import { describe, it, expect } from "vitest";
import { uuidV7, isValid, resolveCorrelation } from "../../lib/observability/correlation.js";

describe("identificador de correlação (FR-037)", () => {
  it("gera UUID versão 7 válido", () => {
    expect(isValid(uuidV7())).toBe(true);
  });

  it("é ordenável por tempo, o que torna a trilha legível em ordem", async () => {
    const a = uuidV7();
    await new Promise((r) => setTimeout(r, 5));
    expect(uuidV7() > a).toBe(true);
  });

  it("preserva o identificador recebido quando é válido", () => {
    const id = uuidV7();
    expect(resolveCorrelation(id)).toEqual({ id, generated: false });
  });

  it("gera e SINALIZA quando ausente ou inválido — o fato precisa ser registrado", () => {
    for (const bad of [null, undefined, "", "nao-e-uuid", "00000000-0000-4000-8000-000000000000"]) {
      const r = resolveCorrelation(bad);
      expect(r.generated).toBe(true);
      expect(isValid(r.id)).toBe(true);
    }
  });
});
