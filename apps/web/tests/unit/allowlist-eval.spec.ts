import { describe, it, expect } from "vitest";
import { avaliarDestino } from "@/lib/destinations/evaluate.js";

describe("avaliação de destinos autorizados", () => {
  const entradas = [
    { id: "1", kind: "host" as const, value: "10.0.0.5", priority: 0 },
    { id: "2", kind: "prefix" as const, value: "10.0.0.0/24", priority: 0 },
    { id: "3", kind: "domain" as const, value: "*.lab.cliente", priority: 0 },
  ];

  it("lista vazia nega", () => {
    expect(avaliarDestino([], "10.0.0.5").covered).toBe(false);
  });

  it("host exato cobre", () => {
    const r = avaliarDestino([entradas[0]!], "10.0.0.5");
    expect(r.covered).toBe(true);
    if (r.covered === true) expect(r.matchedEntry).toBe("1");
  });

  it("prefixo CIDR cobre", () => {
    const r = avaliarDestino([entradas[1]!], "router.lab", { resolvedAddresses: ["10.0.0.99"] });
    expect(r.covered).toBe(true);
  });

  it("DNS resolvido fora da faixa nega", () => {
    const r = avaliarDestino([entradas[1]!], "gw.cliente", { resolvedAddresses: ["192.168.1.1"] });
    expect(r.covered).toBe(false);
  });

  it("falha de resolução é indeterminate", () => {
    expect(avaliarDestino(entradas, "gw.cliente", { resolutionFailed: true }).covered).toBe(
      "indeterminate",
    );
  });

  it("empate irresolvível registra conflito", () => {
    const r = avaliarDestino(
      [
        { id: "a", kind: "host", value: "10.0.0.5", priority: 0 },
        { id: "b", kind: "host", value: "10.0.0.5", priority: 0 },
      ],
      "10.0.0.5",
    );
    expect(r.policyConflict).toBe(true);
    expect(r.covered).toBe(false);
  });

  it("curinga de domínio cobre subdomínio", () => {
    const r = avaliarDestino([entradas[2]!], "sw1.lab.cliente");
    expect(r.covered).toBe(true);
  });
});
