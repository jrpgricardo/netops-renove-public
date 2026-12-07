import { describe, it, expect } from "vitest";
import {
  validarEnderecoGerenciamento,
  DispositivoInvalidoError,
  DestinoNaoAutorizadoError,
  EnderecoDuplicadoError,
} from "@/lib/devices/registry.js";
import { acaoSugerida } from "@/lib/devices/states.js";

describe("validação de endereço de gerenciamento", () => {
  it("recusa endereço vazio", () => {
    expect(() => validarEnderecoGerenciamento("")).toThrow(DispositivoInvalidoError);
    expect(() => validarEnderecoGerenciamento("   ")).toThrow(DispositivoInvalidoError);
  });

  it("recusa credencial ou URL embutida", () => {
    for (const endereco of ["user@host", "ssh://host", "https://host", "http://host"]) {
      expect(() => validarEnderecoGerenciamento(endereco)).toThrow(DispositivoInvalidoError);
    }
  });

  it("aceita IPv4 e hostname simples", () => {
    expect(() => validarEnderecoGerenciamento("10.0.0.1")).not.toThrow();
    expect(() => validarEnderecoGerenciamento("switch-core.lab")).not.toThrow();
  });
});

describe("classes de erro do registro", () => {
  it("expõem nome e campos esperados", () => {
    const inv = new DispositivoInvalidoError("plataforma_invalida");
    expect(inv.name).toBe("DispositivoInvalidoError");
    expect(inv.motivo).toBe("plataforma_invalida");

    const dest = new DestinoNaoAutorizadoError("10.0.0.1");
    expect(dest.name).toBe("DestinoNaoAutorizadoError");
    expect(dest.host).toBe("10.0.0.1");

    const dup = new EnderecoDuplicadoError("uuid-1");
    expect(dup.name).toBe("EnderecoDuplicadoError");
    expect(dup.existingId).toBe("uuid-1");
  });
});

describe("ação sugerida por estado", () => {
  it("cobre estados conhecidos e fallback", () => {
    expect(acaoSugerida("validated")).toMatch(/conectividade/i);
    expect(acaoSugerida("estado_desconhecido")).toBe("Consultar suporte.");
  });
});
