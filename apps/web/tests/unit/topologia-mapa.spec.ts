import { describe, expect, it } from "vitest";
import { agruparSites, arestasDeVizinhos } from "@/lib/ops/topologia-mapa.js";

describe("mapa de topologia", () => {
  it("só extrai vizinho com nome conhecido", () => {
    expect(
      arestasDeVizinhos([{ peer: "10.0.0.9" }, { name: "  sw2 " }, { foo: "x" }, "nope"]),
    ).toEqual(["10.0.0.9", "sw2"]);
    expect(arestasDeVizinhos(null)).toEqual([]);
  });

  it("agrupa site real e não inventa coordenada", () => {
    expect(
      agruparSites([
        { site: "DC-SP", name: "a" },
        { site: "DC-SP", name: "b" },
        { site: "  ", name: "c" },
      ]),
    ).toEqual([
      { site: "DC-SP", dispositivos: 2 },
      { site: "(sem site)", dispositivos: 1 },
    ]);
  });
});
