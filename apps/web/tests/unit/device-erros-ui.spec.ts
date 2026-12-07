import { describe, it, expect } from "vitest";
import { mensagemErroApi } from "@/lib/devices/erros-ui.js";

describe("mensagens de erro sanitizadas — dispositivos", () => {
  it("traduz motivos conhecidos sem expor valores", () => {
    expect(mensagemErroApi("dispositivo_invalido:endereco_vazio")).toMatch(/endereço/i);
    expect(mensagemErroApi("dispositivo_invalido:credencial_embutida")).toMatch(/host ou IP/i);
    expect(mensagemErroApi("destino_nao_autorizado")).toMatch(/allowlist/i);
    expect(mensagemErroApi("endereco_duplicado:uuid")).toMatch(/já existe/i);
  });

  it("fallback genérico para código desconhecido", () => {
    expect(mensagemErroApi("codigo_inexistente")).toMatch(/recusada/i);
  });
});
