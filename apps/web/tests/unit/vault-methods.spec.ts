import { describe, it, expect } from "vitest";
import {
  AUTH_METHODS,
  METHODS,
  isAuthMethod,
  assertSecretShape,
  InvalidSecretError,
} from "../../lib/vault/methods.js";
import { chavePrivadaSintetica, segredoSintetico } from "../support/secrets.js";

/**
 * T059 · Catálogo de tipos de autenticação (FR-026).
 *
 * A validação de forma existe para recusar cedo um valor obviamente errado —
 * depois da escrita não há leitura, e um segredo truncado só apareceria no
 * Incremento 2, na hora de conectar ao equipamento. Os casos abaixo insistem
 * na propriedade que importa: a recusa nunca cita o valor recebido.
 */
const CHAVE_PEM = chavePrivadaSintetica();

describe("catálogo de tipos de autenticação", () => {
  it("FR-026 + B-034: quatro tipos catalogados, com rótulo textual", () => {
    expect(AUTH_METHODS).toEqual(["ssh_password", "ssh_key", "api_token", "https_basic"]);
    for (const m of AUTH_METHODS) {
      expect(METHODS[m].label.length).toBeGreaterThan(10);
      expect(METHODS[m].secretField).toBeTruthy();
    }
  });

  it("isAuthMethod reconhece o que existe e recusa o resto", () => {
    expect(isAuthMethod("ssh_key")).toBe(true);
    expect(isAuthMethod("https_basic")).toBe(true);
    for (const v of ["ssh", "SSH_KEY", "", null, 42, undefined, {}]) {
      expect(isAuthMethod(v), JSON.stringify(v)).toBe(false);
    }
  });

  describe("forma do segredo", () => {
    it("aceita valores plausíveis de cada tipo", () => {
      expect(() => assertSecretShape("ssh_password", segredoSintetico())).not.toThrow();
      expect(() => assertSecretShape("api_token", segredoSintetico())).not.toThrow();
      expect(() => assertSecretShape("ssh_key", CHAVE_PEM)).not.toThrow();
      expect(() =>
        assertSecretShape("https_basic", {
          username: "ro-lab",
          password: segredoSintetico(),
        }),
      ).not.toThrow();
    });

    it("recusa valor curto demais para o tipo", () => {
      expect(() => assertSecretShape("ssh_password", "curta")).toThrow(InvalidSecretError);
      expect(() => assertSecretShape("api_token", "curto")).toThrow(InvalidSecretError);
      expect(() => assertSecretShape("ssh_key", "x".repeat(199))).toThrow(InvalidSecretError);
    });

    it("chave privada precisa parecer uma chave privada", () => {
      // Longa o bastante, mas sem cabeçalho PEM: quase certamente uma colagem
      // errada, e gravar isso no cofre custaria uma investigação no Incremento 2.
      expect(() => assertSecretShape("ssh_key", "y".repeat(400))).toThrow(InvalidSecretError);
    });

    it("a mensagem de recusa cita a REGRA, nunca o valor (SR-002)", () => {
      // Longo o bastante para o comprimento mínimo, mas sem cabeçalho PEM:
      // recusado por FORMA, com o valor inteiro em mãos da função.
      const segredo = segredoSintetico("sentinela") + "z".repeat(200);
      try {
        assertSecretShape("ssh_key", segredo);
        expect.unreachable("deveria ter recusado");
      } catch (err) {
        expect(err).toBeInstanceOf(InvalidSecretError);
        const texto = `${(err as Error).message} ${(err as Error).stack ?? ""}`;
        expect(texto).not.toContain(segredo);
        expect((err as InvalidSecretError).method).toBe("ssh_key");
      }
    });
  });
});
