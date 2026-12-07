import { describe, expect, it } from "vitest";
import { filtrarAlvos, type AlvoPaleta } from "@/components/shell/command-palette";

const ALVOS: AlvoPaleta[] = [
  { href: "/painel", label: "Hoje", grupo: "tela" },
  { href: "/dispositivos", label: "Inventário", grupo: "tela" },
  { href: "/dispositivos/abc", label: "Core-01 · DC-SP", grupo: "dispositivo" },
];

describe("paleta de comando", () => {
  it("consulta vazia devolve as telas e os dispositivos reais", () => {
    expect(filtrarAlvos(ALVOS, "  ").map((a) => a.label)).toEqual([
      "Hoje",
      "Inventário",
      "Core-01 · DC-SP",
    ]);
  });

  it("filtra por nome sem inventar alvo", () => {
    expect(filtrarAlvos(ALVOS, "core").map((a) => a.href)).toEqual(["/dispositivos/abc"]);
    expect(filtrarAlvos(ALVOS, "inexistente")).toEqual([]);
  });
});
