import { describe, expect, it } from "vitest";
import {
  DRIVER_POR_PLATAFORMA,
  capacidadePorPlataforma,
} from "@/lib/devices/napalm-capacidade.js";

describe("capacidade NAPALM por plataforma", () => {
  it("ios-xe oferece os quatro getters do pacote, sem LLDP", () => {
    const capa = capacidadePorPlataforma("ios-xe");
    expect(capa.suportada).toBe(true);
    expect(capa.napalmDriver).toBe("ios");
    const nomes = capa.getters.filter((g) => g.disponivel).map((g) => g.getter);
    expect(nomes).toEqual([
      "get_facts",
      "get_interfaces",
      "get_route_to",
      "get_bgp_neighbors",
    ]);
    expect(capa.getters.find((g) => g.getter === "get_route_to")?.exigePrefixoIpv4).toBe(true);
    expect(nomes.join(" ")).not.toContain("lldp");
  });

  it("junos/eos/fortios/routeros têm driver mapeado", () => {
    expect(DRIVER_POR_PLATAFORMA.junos).toBe("junos");
    expect(DRIVER_POR_PLATAFORMA.eos).toBe("eos");
    expect(DRIVER_POR_PLATAFORMA.fortios).toBe("fortios");
    expect(DRIVER_POR_PLATAFORMA.routeros).toBe("ros");
    for (const id of ["junos", "eos", "fortios", "routeros"] as const) {
      const capa = capacidadePorPlataforma(id);
      expect(capa.suportada).toBe(true);
      expect(capa.napalmDriver).toBe(DRIVER_POR_PLATAFORMA[id]);
      expect(capa.getters.some((g) => g.getter === "get_facts" && g.disponivel)).toBe(true);
    }
  });

  it("plataforma fora do suporte não inventa getter disponível", () => {
    const capa = capacidadePorPlataforma("nxos-desconhecido");
    expect(capa.suportada).toBe(false);
    expect(capa.napalmDriver).toBeNull();
    expect(capa.getters.every((g) => g.disponivel === false)).toBe(true);
  });
});
