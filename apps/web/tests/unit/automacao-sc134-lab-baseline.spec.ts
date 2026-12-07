import { describe, expect, it } from "vitest";
import { DomainError } from "../../lib/api/session.js";
import { validateRouterOsBridgeVlanParams } from "../../lib/automacao/routeros-vlan-precheck.js";
import {
  SC134_LAB_BASELINE_PROBE_PARAMS,
  SC134_LAB_BRIDGE,
  assertBaselineLabAntesSessao,
  assertBaselineLabParamsHomologados,
  assertBaselinePresenteNoInventario,
  assertBaselinePresenteNoSummary,
  avaliarBaselineLabSc134,
} from "../../lib/automacao/sc134-lab-baseline.js";

describe("avaliarBaselineLabSc134 (T1285)", () => {
  it("ok quando bridge-lab e ether2 na bridge", () => {
    expect(
      avaliarBaselineLabSc134({
        bridges: [{ name: SC134_LAB_BRIDGE }],
        ports: [{ bridge: SC134_LAB_BRIDGE, interface: "ether2" }],
      }),
    ).toEqual({ ok: true });
  });

  it("routeros_bridge_ausente sem bridge-lab", () => {
    expect(
      avaliarBaselineLabSc134({ bridges: [], ports: [] }),
    ).toEqual({ ok: false, codigo: "routeros_bridge_ausente" });
  });

  it("interface_fora_da_bridge quando ether2 em outra bridge", () => {
    expect(
      avaliarBaselineLabSc134({
        bridges: [{ name: SC134_LAB_BRIDGE }],
        ports: [{ bridge: "outra", interface: "ether2" }],
      }),
    ).toEqual({ ok: false, codigo: "interface_fora_da_bridge" });
  });

  it("routeros_interface_ausente quando ether2 inexistente", () => {
    expect(
      avaliarBaselineLabSc134({
        bridges: [{ name: SC134_LAB_BRIDGE }],
        ports: [{ bridge: SC134_LAB_BRIDGE, interface: "ether3" }],
      }),
    ).toEqual({ ok: false, codigo: "routeros_interface_ausente" });
  });

  it("params homologados batem com probe RO", () => {
    expect(assertBaselineLabParamsHomologados(SC134_LAB_BASELINE_PROBE_PARAMS)).toEqual({
      ok: true,
    });
    expect(validateRouterOsBridgeVlanParams(SC134_LAB_BASELINE_PROBE_PARAMS)).toMatchObject({
      ok: true,
    });
    expect(
      assertBaselinePresenteNoInventario(
        [{ name: SC134_LAB_BRIDGE }],
        [{ bridge: SC134_LAB_BRIDGE, interface: "ether2" }],
      ),
    ).toEqual({ ok: true });
  });

  it("params rejeitam bridge ou tagged fora do baseline", () => {
    expect(assertBaselineLabParamsHomologados({ bridge: "outra" })).toEqual({
      ok: false,
      codigo: "lab_baseline_ausente",
    });
    expect(
      assertBaselineLabParamsHomologados({ bridge: SC134_LAB_BRIDGE, tagged: ["ether3"] }),
    ).toEqual({ ok: false, codigo: "lab_baseline_ausente" });
  });

  it("summary live exige bridge-lab presente", () => {
    expect(
      assertBaselinePresenteNoSummary({
        bridge: SC134_LAB_BRIDGE,
        vlan_id: 3000,
        bridge_present: true,
      }),
    ).toEqual({ ok: true });
    expect(
      assertBaselinePresenteNoSummary({
        bridge: "outra",
        vlan_id: 3000,
        bridge_present: true,
      }),
    ).toEqual({ ok: false, codigo: "lab_baseline_ausente" });
    expect(
      assertBaselinePresenteNoSummary({
        bridge: SC134_LAB_BRIDGE,
        vlan_id: 3000,
        bridge_present: false,
      }),
    ).toEqual({ ok: false, codigo: "routeros_bridge_ausente" });
  });

  it("assertBaselineLabAntesSessao falha fechada e no-op sem probe", async () => {
    await expect(assertBaselineLabAntesSessao({})).resolves.toBeUndefined();
    await expect(
      assertBaselineLabAntesSessao({
        baselineProbe: () =>
          Promise.resolve({ ok: false, codigo: "lab_baseline_ausente" as const }),
      }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
