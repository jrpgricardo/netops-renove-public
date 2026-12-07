import { describe, it, expect } from "vitest";
import { montarComparacaoDescoberta } from "@/lib/devices/discovery.js";

describe("montarComparacaoDescoberta", () => {
  const dispositivo = {
    id: "d1",
    name: "sw-core",
    vendorId: "juniper",
    platformId: "junos",
  };

  it("destaca divergência de fabricante com rótulo textual", () => {
    const visao = montarComparacaoDescoberta(dispositivo, {
      id: "dr1",
      validationAttemptId: "va1",
      collectedAt: new Date(),
      reportedHostname: "sw-core",
      reportedVendor: "cisco",
      reportedModel: null,
      osVersion: "17.9",
      serialNumber: "ABC",
      uptimeSeconds: null,
      interfaceCount: 24,
      partial: false,
    });
    const fab = visao.campos.find((c) => c.campo === "vendorId");
    expect(fab?.divergente).toBe(true);
    expect(visao.temDivergencia).toBe(true);
  });

  it("marca campos indisponíveis quando partial", () => {
    const visao = montarComparacaoDescoberta(dispositivo, {
      id: "dr2",
      validationAttemptId: "va2",
      collectedAt: new Date(),
      reportedHostname: null,
      reportedVendor: null,
      reportedModel: null,
      osVersion: null,
      serialNumber: null,
      uptimeSeconds: null,
      interfaceCount: null,
      partial: true,
    });
    expect(visao.limitacaoColeta).toContain("Coleta parcial");
    expect(visao.campos.every((c) => c.indisponivel || c.declarado !== null)).toBe(true);
  });
});
