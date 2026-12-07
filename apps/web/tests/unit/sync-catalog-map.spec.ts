import { describe, it, expect } from "vitest";
import { mapearVendorPlataforma, portaPadrao } from "@/lib/sync/catalog-map.js";

describe("mapeamento fabricante Nautobot → catálogo NetOps", () => {
  it("mapeia Cisco por fabricante", () => {
    expect(mapearVendorPlataforma("Cisco Systems", null)).toEqual({
      vendorId: "cisco",
      platformId: "ios-xe",
    });
  });

  it("mapeia Cisco por modelo IOS", () => {
    expect(mapearVendorPlataforma(null, "Catalyst 9300 IOS-XE")).toEqual({
      vendorId: "cisco",
      platformId: "ios-xe",
    });
  });

  it("mapeia Fortinet", () => {
    expect(mapearVendorPlataforma("Fortinet", "FortiGate 60F")).toEqual({
      vendorId: "fortinet",
      platformId: "fortios",
    });
  });

  it("mapeia Juniper", () => {
    expect(mapearVendorPlataforma("Juniper Networks", "SRX340")).toEqual({
      vendorId: "juniper",
      platformId: "junos",
    });
  });

  it("mapeia MikroTik", () => {
    expect(mapearVendorPlataforma("MikroTik", "CCR1036")).toEqual({
      vendorId: "mikrotik",
      platformId: "routeros",
    });
  });

  it("retorna null para fabricante desconhecido", () => {
    expect(mapearVendorPlataforma("Desconhecido SA", "Modelo X")).toBeNull();
    expect(mapearVendorPlataforma(null, null)).toBeNull();
  });
});

describe("porta padrão por plataforma", () => {
  it("FortiOS usa HTTPS (443)", () => {
    expect(portaPadrao("fortios")).toBe(443);
  });

  it("RouterOS usa HTTPS REST (443) por padrão", () => {
    expect(portaPadrao("routeros", {})).toBe(443);
  });

  it("plataformas SSH usam 22", () => {
    expect(portaPadrao("ios-xe")).toBe(22);
    expect(portaPadrao("junos")).toBe(22);
  });

  it("CML controller usa HTTPS (443)", () => {
    expect(portaPadrao("cml")).toBe(443);
  });
});