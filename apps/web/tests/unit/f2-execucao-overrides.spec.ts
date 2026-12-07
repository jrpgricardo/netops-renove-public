import { describe, expect, it } from "vitest";
import {
  motivoOverridePedidoExecucao,
  parametrosEfetivosDeLaunch,
  pinSshParaRollbackCml,
} from "@/lib/automacao/f2-execucao-overrides.js";

const PIN = "ab".repeat(32);

describe("motivoOverridePedidoExecucao", () => {
  it("ignora pedido vazio e slug que não é F2 HW", () => {
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object",
        parameters: { fortios_tls_validate: false, correlation_id: "x" },
      }),
    ).toBeNull();
  });

  it("recusa TLS desligado, correlation do cliente e type fora de ipmask no Forti HW", () => {
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object-hw",
        parameters: { fortios_tls_validate: false },
      }),
    ).toBe("fortios_tls_validate_desligado");
    for (const valor of ["false", "no", "off", "0", 0, null] as const) {
      expect(
        motivoOverridePedidoExecucao({
          slug: "lab-fortios-address-object-hw",
          parameters: { fortios_tls_validate: valor },
        }),
      ).toBe("fortios_tls_validate_desligado");
    }
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object-hw",
        parameters: { fortios_tls_validate: true },
      }),
    ).toBeNull();
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object-hw-rollback",
        planParameters: { fortios_tls_validate: "false" },
      }),
    ).toBe("fortios_tls_validate_desligado");
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object-hw",
        parameters: { correlation_id: "cliente" },
      }),
    ).toBe("correlation_id_cliente");
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-fortios-address-object-hw",
        parameters: { type: "fqdn" },
      }),
    ).toBe("type_nao_ipmask");
  });

  it("recusa pin SSH que não contém o fingerprint do device", () => {
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-cml-iosxe-vlan",
        parameters: { ssh_known_host_entry: "host ssh-ed25519 AAAA" },
        knownHostFingerprint: PIN,
      }),
    ).toBe("ssh_known_host_divergente");
    expect(
      motivoOverridePedidoExecucao({
        slug: "lab-cml-iosxe-vlan",
        parameters: { ssh_known_host_entry: `lab ${PIN}` },
        knownHostFingerprint: PIN,
      }),
    ).toBeNull();
  });
});

describe("parametrosEfetivosDeLaunch", () => {
  it("mantém o plano e ignora intento enviado no pedido", () => {
    const out = parametrosEfetivosDeLaunch({
      slug: "lab-routeros-bridge-vlan-hw",
      planParameters: { vlan_id: 3001, tagged: ["ether2"], state: "present" },
      pedido: {
        vlan_id: 3008,
        tagged: ["ether9"],
        state: "absent",
        subnet: "198.51.100.9/32",
        name: "outro",
        correlation_id: "cliente",
        ssh_known_host_entry: "forjado",
        fortios_tls_validate: true,
      },
    });
    expect(out).toEqual({ vlan_id: 3001, tagged: ["ether2"], state: "present" });
  });

  it("copia só o pin no CML e o TLS true no Forti HW", () => {
    expect(
      parametrosEfetivosDeLaunch({
        slug: "lab-cml-iosxe-vlan",
        planParameters: { vlan_id: 3001 },
        pedido: { ssh_known_host_entry: `lab ${PIN}`, vlan_id: 9 },
      }),
    ).toEqual({ vlan_id: 3001, ssh_known_host_entry: `lab ${PIN}` });
    expect(
      parametrosEfetivosDeLaunch({
        slug: "lab-fortios-address-object-hw",
        planParameters: { subnet: "203.0.113.10/32" },
        pedido: { fortios_tls_validate: true, subnet: "198.51.100.1/32" },
      }),
    ).toEqual({ subnet: "203.0.113.10/32", fortios_tls_validate: true });
  });
});

describe("pinSshParaRollbackCml", () => {
  it("reutiliza só a linha que ainda contém o fingerprint do device", () => {
    const entrada = `lab ${PIN}`;
    expect(pinSshParaRollbackCml({
      exige: false,
      entradaGravada: entrada,
      knownHostFingerprint: PIN,
    })).toEqual({ status: "nao_aplica" });
    expect(pinSshParaRollbackCml({
      exige: true,
      entradaGravada: entrada,
      knownHostFingerprint: PIN,
    })).toEqual({ status: "ok", entry: entrada });
    expect(pinSshParaRollbackCml({
      exige: true,
      entradaGravada: null,
      knownHostFingerprint: PIN,
    })).toEqual({ status: "ausente" });
    expect(pinSshParaRollbackCml({
      exige: true,
      entradaGravada: "lab forjado",
      knownHostFingerprint: PIN,
    })).toEqual({ status: "ausente" });
  });
});
