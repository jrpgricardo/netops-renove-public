import { describe, expect, it } from "vitest";
import {
  F2_FORTIOS_ADDRESS_NAME_PREFIX,
  assertVdomNaF2Fortios,
  ehEnderecoDocumentacaoLabF2Fortios,
  validateF2FortiosAddressParams,
  validateF2FortiosAddressPlanParameters,
} from "@/lib/automacao/f2-fortios-address-precheck.js";

describe("f2-fortios-address-precheck", () => {
  it("aceita create com name lab + subnet", () => {
    const r = validateF2FortiosAddressParams({
      name: "netops-lab-addr-demo",
      state: "present",
      subnet: "10.99.1.0/24",
    });
    expect(r).toEqual({
      ok: true,
      value: {
        name: "netops-lab-addr-demo",
        state: "present",
        subnet: "10.99.1.0/24",
      },
    });
    expect(F2_FORTIOS_ADDRESS_NAME_PREFIX).toBe("netops-lab-");
  });

  it("aceita create com ip literal", () => {
    const r = validateF2FortiosAddressPlanParameters({
      name: "netops-lab-host-a",
      ip: "10.99.1.10",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.ip).toBe("10.99.1.10");
      expect(r.value.state).toBe("present");
    }
  });

  it("aceita absent só com name lab", () => {
    const r = validateF2FortiosAddressParams({
      name: "netops-lab-addr-demo",
      state: "absent",
    });
    expect(r).toEqual({
      ok: true,
      value: { name: "netops-lab-addr-demo", state: "absent" },
    });
  });

  it("rejeita name sem prefixo lab", () => {
    expect(
      validateF2FortiosAddressParams({
        name: "prod-addr",
        subnet: "10.0.0.0/24",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
  });

  it("rejeita present sem subnet/ip", () => {
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-addr-demo",
        state: "present",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
  });

  it("rejeita campos policy/nat/route/interface/vdom", () => {
    for (const key of ["policyid", "nat", "route", "interface", "vdom"]) {
      expect(
        validateF2FortiosAddressParams({
          name: "netops-lab-addr-demo",
          subnet: "10.99.1.0/24",
          [key]: "x",
        }),
      ).toEqual({
        ok: false,
        codigo: "f2_fortios_operacao_nao_permitida",
      });
    }
  });

  it("aceita type ipmask e rejeita type inválido", () => {
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-ao-f2-20260925",
        state: "present",
        type: "ipmask",
        subnet: "203.0.113.50/32",
      }).ok,
    ).toBe(true);
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-ao-f2-20260925",
        state: "present",
        type: "fqdn",
        subnet: "203.0.113.50/32",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
  });

  it("reconhece endereços RFC5737 de documentação lab", () => {
    expect(ehEnderecoDocumentacaoLabF2Fortios("203.0.113.50/32")).toBe(true);
    expect(ehEnderecoDocumentacaoLabF2Fortios("192.0.2.1")).toBe(true);
    expect(ehEnderecoDocumentacaoLabF2Fortios("10.0.0.1")).toBe(false);
  });

  it("assertVdomNaF2Fortios aceita N/A e rejeita VDOM nomeado", () => {
    expect(assertVdomNaF2Fortios(undefined)).toEqual({ ok: true, vdom: "N/A" });
    expect(assertVdomNaF2Fortios(null)).toEqual({ ok: true, vdom: "N/A" });
    expect(assertVdomNaF2Fortios("N/A")).toEqual({ ok: true, vdom: "N/A" });
    expect(assertVdomNaF2Fortios("n/a")).toEqual({ ok: true, vdom: "N/A" });
    expect(assertVdomNaF2Fortios("root")).toEqual({
      ok: false,
      codigo: "f2_fortios_vdom_nao_aplicavel_obrigatorio",
    });
    expect(assertVdomNaF2Fortios("lab")).toEqual({
      ok: false,
      codigo: "f2_fortios_vdom_nao_aplicavel_obrigatorio",
    });
  });

  it("rejeita objeto inválido e subnet malformada", () => {
    expect(validateF2FortiosAddressParams(null)).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(validateF2FortiosAddressParams([])).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-addr-demo",
        subnet: "10.99.1.0/99",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-addr-demo",
        ip: "999.1.1.1",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-addr-demo",
        state: "maybe",
        subnet: "10.99.1.0/24",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-addr-demo",
        subnet: "10.99.1.0/24",
        extra: 1,
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
    expect(
      validateF2FortiosAddressParams({
        name: "netops-lab-",
        subnet: "10.99.1.0/24",
      }),
    ).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_fortios_address",
    });
  });
});
