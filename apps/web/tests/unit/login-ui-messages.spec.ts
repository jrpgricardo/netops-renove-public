import { describe, expect, it } from "vitest";
import { LOGIN_ERRO_GENERICO } from "@/lib/auth/login-ui-messages.js";

describe("LOGIN_ERRO_GENERICO (SR-010)", () => {
  it("é mensagem em português sem códigos internos da API", () => {
    expect(LOGIN_ERRO_GENERICO.length).toBeGreaterThan(20);
    expect(LOGIN_ERRO_GENERICO).toMatch(/autenticar/i);
    for (const vazado of [
      "credenciais_invalidas",
      "bloqueio_temporario",
      "erro_interno",
      "limite_de_tentativas",
      "retry_after",
    ]) {
      expect(LOGIN_ERRO_GENERICO.toLowerCase()).not.toContain(vazado);
    }
  });
});
