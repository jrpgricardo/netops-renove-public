import { describe, expect, it } from "vitest";
import {
  normalizarAuthMethods,
  plataformaAceitaMetodo,
} from "@/lib/devices/catalog.js";
import {
  portaPadrao,
  portaPadraoHttpsRouterOs,
  ROUTEROS_HTTPS_DEFAULT_PORT,
} from "@/lib/sync/catalog-map.js";

describe("catálogo RouterOS HTTPS REST (https_basic)", () => {
  it("aceita https_basic junto com métodos SSH; api_token só se listado", () => {
    const metodos = normalizarAuthMethods(["ssh_password", "ssh_key", "https_basic"]);
    expect(metodos).toEqual(["ssh_password", "ssh_key", "https_basic"]);
    expect(plataformaAceitaMetodo(metodos, "https_basic")).toBe(true);
    expect(plataformaAceitaMetodo(metodos, "ssh_password")).toBe(true);
    expect(plataformaAceitaMetodo(metodos, "api_token")).toBe(false);
  });

  it("ignora métodos desconhecidos na normalização", () => {
    expect(normalizarAuthMethods(["https_basic", "ldap", "ssh_key"])).toEqual([
      "https_basic",
      "ssh_key",
    ]);
  });

  it("porta padrão RouterOS é HTTPS 443", () => {
    expect(ROUTEROS_HTTPS_DEFAULT_PORT).toBe(443);
    expect(portaPadrao("routeros", {})).toBe(443);
    expect(portaPadraoHttpsRouterOs({})).toBe(443);
  });

  it("NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT sobrescreve a porta RouterOS", () => {
    expect(portaPadrao("routeros", { NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT: "8443" })).toBe(
      8443,
    );
    expect(portaPadraoHttpsRouterOs({ NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT: "8443" })).toBe(
      8443,
    );
  });

  it("valor inválido de env cai no default 443", () => {
    expect(portaPadrao("routeros", { NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT: "abc" })).toBe(
      443,
    );
    expect(portaPadrao("routeros", { NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT: "0" })).toBe(443);
    expect(portaPadrao("routeros", { NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT: "70000" })).toBe(
      443,
    );
  });

  it("outras plataformas permanecem inalteradas", () => {
    expect(portaPadrao("fortios", {})).toBe(443);
    expect(portaPadrao("cml", {})).toBe(443);
    expect(portaPadrao("ios-xe", {})).toBe(22);
    expect(portaPadrao("junos", {})).toBe(22);
  });
});