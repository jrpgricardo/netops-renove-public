import { describe, expect, it } from "vitest";
import { linhasDeDiff, reforcarMascara } from "../../lib/devices/oxidized-mascara.js";
import { validarIdentidadeNo, VinculoInvalidoError } from "../../lib/devices/oxidized-vinculo.js";

const SEGREDO = "NetopsSegredoTeste-9f3a";

describe("leitura Oxidized", () => {
  it("mascara o segredo conhecido antes da resposta", () => {
    const { linhas } = reforcarMascara([`password ${SEGREDO}`, "description nova"]);
    expect(linhas.join("\n")).not.toContain(SEGREDO);
    expect(linhas[1]).toBe("description nova");
  });

  it("não publica a omissão como linha de diff", () => {
    expect(
      linhasDeDiff([
        "description nova",
        "[linha sensível omitida]",
        "[bloco privado omitido]",
      ]),
    ).toEqual(["description nova"]);
  });

  it("omite linha com formato de segredo não coberto", () => {
    const { linhas, incompleto } = reforcarMascara(["enable secret 5 $1$abcdefgh"]);
    expect(linhas).toEqual(["[linha sensível omitida]"]);
    expect(incompleto).toBe(true);
    expect(linhas.join("\n")).not.toContain("$1$abcdefgh");
  });

  it("rejeita identificador ambíguo", () => {
    expect(() => validarIdentidadeNo("../sw", null)).toThrow(VinculoInvalidoError);
    expect(() => validarIdentidadeNo("sw/core", null)).toThrow(VinculoInvalidoError);
    expect(() => validarIdentidadeNo("sw-core", "sede/a")).not.toThrow();
  });
});
