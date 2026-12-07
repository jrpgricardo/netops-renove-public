import { describe, it, expect } from "vitest";
import {
  ACAO_SUGERIDA,
  PRIORIDADE_ESTADO,
  ROTULO_ESTADO,
  rotuloEstado,
} from "@/lib/devices/states.js";

describe("estados UX dispositivo", () => {
  it("not_validated e validation_required têm rótulos distintos", () => {
    expect(ROTULO_ESTADO.not_validated).not.toBe(ROTULO_ESTADO.validation_required);
    expect(ACAO_SUGERIDA.not_validated).not.toBe(ACAO_SUGERIDA.validation_required);
  });

  it("validation_required prioriza na ordenação", () => {
    expect(PRIORIDADE_ESTADO.validation_required).toBeLessThan(
      PRIORIDADE_ESTADO.not_validated,
    );
  });

  it("rotuloEstado devolve texto legível", () => {
    expect(rotuloEstado("validated")).toBe("Validado");
  });
});
