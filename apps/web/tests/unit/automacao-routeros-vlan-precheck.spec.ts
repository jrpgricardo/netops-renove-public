import { describe, expect, it } from "vitest";
import {
  ROUTEROS_VLAN_ID_MAX,
  ROUTEROS_VLAN_ID_MIN,
  isRouterOsVlanCommand,
  validateRouterOsBridgeVlanParams,
} from "../../lib/automacao/routeros-vlan-precheck.js";

const basePresent = {
  bridge: "bridge1",
  vlan_id: 3005,
  state: "present" as const,
  name: "vlan3005",
  tagged: ["ether2"],
  untagged: [] as string[],
};

describe("routeros-vlan-precheck estrutural (W1 / ADR-0038)", () => {
  it("aceita limites 3000 e 3010", () => {
    for (const vlan_id of [ROUTEROS_VLAN_ID_MIN, ROUTEROS_VLAN_ID_MAX]) {
      const r = validateRouterOsBridgeVlanParams({ ...basePresent, vlan_id });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value.vlan_id).toBe(vlan_id);
    }
  });

  it("rejeita vlan_id fora da faixa", () => {
    for (const vlan_id of [2999, 3011]) {
      const r = validateRouterOsBridgeVlanParams({ ...basePresent, vlan_id });
      expect(r).toEqual({ ok: false, codigo: "routeros_vlan_id_invalido" });
    }
  });

  it("rejeita bridge ausente", () => {
    expect(validateRouterOsBridgeVlanParams({ ...basePresent, bridge: "" })).toEqual({
      ok: false,
      codigo: "routeros_bridge_ausente",
    });
    expect(
      validateRouterOsBridgeVlanParams({
        vlan_id: 3005,
        state: "present",
        name: "vlan3005",
        tagged: ["ether2"],
      }),
    ).toEqual({
      ok: false,
      codigo: "routeros_bridge_ausente",
    });
  });

  it("rejeita present sem tagged ou sem name", () => {
    expect(
      validateRouterOsBridgeVlanParams({ ...basePresent, tagged: [] }),
    ).toEqual({ ok: false, codigo: "parametro_invalido_lab_routeros_vlan" });
    expect(
      validateRouterOsBridgeVlanParams({ ...basePresent, name: undefined }),
    ).toEqual({ ok: false, codigo: "parametro_invalido_lab_routeros_vlan" });
  });

  it("aceita absent sem tagged/name", () => {
    const r = validateRouterOsBridgeVlanParams({
      bridge: "bridge1",
      vlan_id: 3001,
      state: "absent",
    });
    expect(r.ok).toBe(true);
  });

  it("rejeita propriedades extras / lixo", () => {
    expect(
      validateRouterOsBridgeVlanParams({ ...basePresent, ssh_cmd: "evil" }),
    ).toEqual({ ok: false, codigo: "parametro_invalido_lab_routeros_vlan" });
    expect(validateRouterOsBridgeVlanParams(null)).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_routeros_vlan",
    });
  });

  it("isRouterOsVlanCommand normaliza mikrotik", () => {
    expect(isRouterOsVlanCommand("vlan", "mikrotik")).toBe(true);
    expect(isRouterOsVlanCommand("vlan", "routeros")).toBe(true);
    expect(isRouterOsVlanCommand("vlan", "cisco_ios_xe")).toBe(false);
    expect(isRouterOsVlanCommand("firewall_policy", "routeros")).toBe(false);
  });
});
