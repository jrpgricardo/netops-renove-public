import { describe, it, expect } from "vitest";
import {
  lerAllowlistDeInstalacao,
  validarDestinoDeInstalacao,
} from "@/lib/devices/installation-allowlist.js";

describe("allowlist de instalação de dispositivo", () => {
  it("lista vazia recusa", () => {
    expect(validarDestinoDeInstalacao("10.0.0.1", []).ok).toBe(false);
  });

  it("host exato permitido", () => {
    expect(validarDestinoDeInstalacao("sw.cliente.test", [".cliente.test"]).ok).toBe(true);
  });

  it("host fora recusado", () => {
    expect(validarDestinoDeInstalacao("sw.atacante.net", [".cliente.test"]).ok).toBe(false);
  });

  it("ler env DEVICE_INSTALLATION_ALLOWLIST", () => {
    const lista = lerAllowlistDeInstalacao({ DEVICE_INSTALLATION_ALLOWLIST: "a.test,.b.test" });
    expect(lista).toEqual(["a.test", ".b.test"]);
  });
});
