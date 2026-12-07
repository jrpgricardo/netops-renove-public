import { describe, expect, it } from "vitest";
import { avaliarInventarioRouterOsVlan } from "../../lib/automacao/routeros-vlan-inventory-eval.js";

const baseParams = {
  bridge: "bridge-lab",
  vlan_id: 3008,
  state: "present" as const,
  name: "lab-3008",
  tagged: ["ether2"],
  untagged: [] as string[],
};

const bridges = [{ name: "bridge-lab" }];
const ports = [{ bridge: "bridge-lab", interface: "ether2" }];

describe("avaliarInventarioRouterOsVlan (espelho worker)", () => {
  it("pre present: ok se VLAN ausente (criação)", () => {
    const r = avaliarInventarioRouterOsVlan(bridges, ports, [], baseParams, "pre");
    expect(r).toMatchObject({ ok: true, phase: "pre" });
  });

  it("pre present: ok idempotente se tagged bate", () => {
    const vlans = [
      { bridge: "bridge-lab", vlan_id: 3008, tagged: ["ether2"], untagged: [] },
    ];
    expect(avaliarInventarioRouterOsVlan(bridges, ports, vlans, baseParams, "pre")).toMatchObject({
      ok: true,
    });
  });

  it("pre present: conflito se tagged diverge", () => {
    const vlans = [
      { bridge: "bridge-lab", vlan_id: 3008, tagged: ["ether3"], untagged: [] },
    ];
    expect(avaliarInventarioRouterOsVlan(bridges, ports, vlans, baseParams, "pre")).toEqual({
      ok: false,
      codigo: "routeros_vlan_conflito",
    });
  });

  it("pre present: nome_colisao em outro vlan-id", () => {
    const vlans = [
      { bridge: "bridge-lab", vlan_id: 3009, comment: "lab-3008", tagged: "ether2" },
    ];
    expect(avaliarInventarioRouterOsVlan(bridges, ports, vlans, baseParams, "pre")).toEqual({
      ok: false,
      codigo: "nome_colisao",
    });
  });

  it("pre absent: ok se VLAN já ausente", () => {
    const r = avaliarInventarioRouterOsVlan(
      bridges,
      ports,
      [],
      { ...baseParams, state: "absent" },
      "pre",
    );
    expect(r).toMatchObject({ ok: true });
  });

  it("post present: ok e divergente", () => {
    const vlansOk = [
      { bridge: "bridge-lab", "vlan-ids": "3008", tagged: "ether2", untagged: "" },
    ];
    expect(
      avaliarInventarioRouterOsVlan(bridges, ports, vlansOk, baseParams, "post"),
    ).toMatchObject({ ok: true, phase: "post" });
    expect(
      avaliarInventarioRouterOsVlan(bridges, ports, [], baseParams, "post"),
    ).toEqual({ ok: false, codigo: "pos_checagem_divergente_routeros_vlan" });
  });

  it("post absent: ok e divergente", () => {
    const params = { ...baseParams, state: "absent" as const };
    expect(avaliarInventarioRouterOsVlan(bridges, ports, [], params, "post")).toMatchObject({
      ok: true,
    });
    expect(
      avaliarInventarioRouterOsVlan(
        bridges,
        ports,
        [{ bridge: "bridge-lab", vlan_id: 3008, tagged: ["ether2"] }],
        params,
        "post",
      ),
    ).toEqual({ ok: false, codigo: "pos_checagem_divergente_routeros_vlan" });
  });

  it("bridge ausente e interface fora da bridge", () => {
    expect(
      avaliarInventarioRouterOsVlan([], ports, [], baseParams, "pre"),
    ).toEqual({ ok: false, codigo: "routeros_bridge_ausente" });
    expect(
      avaliarInventarioRouterOsVlan(
        bridges,
        [{ bridge: "outra", interface: "ether2" }],
        [],
        baseParams,
        "pre",
      ),
    ).toEqual({ ok: false, codigo: "interface_fora_da_bridge" });
  });

  it("bridge_vlan_ambigua com duas entradas", () => {
    const vlans = [
      { bridge: "bridge-lab", vlan_id: 3008, tagged: ["ether2"] },
      { bridge: "bridge-lab", vlan_ids: 3008, tagged: ["ether2"] },
    ];
    expect(avaliarInventarioRouterOsVlan(bridges, ports, vlans, baseParams, "pre")).toEqual({
      ok: false,
      codigo: "bridge_vlan_ambigua",
    });
  });
});
