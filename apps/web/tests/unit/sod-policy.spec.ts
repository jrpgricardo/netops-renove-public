import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type postgres from "postgres";
import type { PlanStructured } from "../../lib/automacao/types.js";
import {
  exigeSegregacaoPessoas,
  isSodPolicy,
  planoIndicaRouterOsVlan,
  resolverSodPolicy,
  sodDefaultDaInstalacao,
} from "../../lib/automacao/sod-policy.js";

const planVlan: PlanStructured = {
  target: "lab-ros",
  action: "Propor bridge-vlan",
  parameters: { vlan_id: 3001, bridge: "br-lab", tagged: ["ether2"], untagged: [], state: "present" },
  impact_summary: "lab",
  estimated_risk: "medium",
};

const planGenerico: PlanStructured = {
  target: "sw-1",
  action: "Propor: vlan",
  parameters: {},
  impact_summary: "x",
  estimated_risk: "low",
};

describe("sod-policy ADR-0039", () => {
  const prevSod = process.env.NETOPS_SOD_DEFAULT;
  beforeEach(() => {
    delete process.env.NETOPS_SOD_DEFAULT;
  });
  afterEach(() => {
    if (prevSod === undefined) delete process.env.NETOPS_SOD_DEFAULT;
    else process.env.NETOPS_SOD_DEFAULT = prevSod;
  });

  it("NETOPS_SOD_DEFAULT override lab_rbac sem binding", async () => {
    process.env.NETOPS_SOD_DEFAULT = "lab_rbac";
    expect(sodDefaultDaInstalacao()).toBe("lab_rbac");
    const tx = ((strings: TemplateStringsArray) => {
      void strings;
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "any", planGenerico)).resolves.toBe("lab_rbac");
  });

  it("isSodPolicy aceita apenas lab_rbac|strict", () => {
    expect(isSodPolicy("lab_rbac")).toBe(true);
    expect(isSodPolicy("strict")).toBe(true);
    expect(isSodPolicy("open")).toBe(false);
  });

  it("planoIndicaRouterOsVlan exige platform routeros + vlan_id/bridge", () => {
    expect(planoIndicaRouterOsVlan("routeros", planVlan)).toBe(true);
    expect(planoIndicaRouterOsVlan("mikrotik", planVlan)).toBe(true);
    expect(planoIndicaRouterOsVlan("cisco_ios_xe", planVlan)).toBe(false);
    expect(planoIndicaRouterOsVlan("routeros", planGenerico)).toBe(false);
  });

  it("exigeSegregacaoPessoas só sob strict", () => {
    expect(exigeSegregacaoPessoas("strict")).toBe(true);
    expect(exigeSegregacaoPessoas("lab_rbac")).toBe(false);
  });

  it("resolverSodPolicy → strict sem device", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join(" ");
      if (q.includes("from device")) return Promise.resolve([]);
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "missing", planVlan)).resolves.toBe("strict");
  });

  it("resolverSodPolicy → lab_rbac com binding lab_routeros_vlan", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join(" ");
      if (q.includes("from device")) {
        return Promise.resolve([{ platform_id: "routeros" }]);
      }
      if (q.includes("from automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "dev-1", planVlan)).resolves.toBe("lab_rbac");
  });

  it("resolverSodPolicy → strict para simulador_iosxe_vlan mesmo com vlan params", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join(" ");
      if (q.includes("from device")) {
        return Promise.resolve([{ platform_id: "cisco_ios_xe" }]);
      }
      if (q.includes("from automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "simulador_iosxe_vlan" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "sim-1", planVlan)).resolves.toBe("strict");
  });

  it("resolverSodPolicy → strict se routeros/vlan sem binding lab_routeros_vlan", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join(" ");
      if (q.includes("from device")) {
        return Promise.resolve([{ platform_id: "routeros" }]);
      }
      if (q.includes("from automation_inventory_binding")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "dev-2", planVlan)).resolves.toBe("strict");
  });

  it("resolverSodPolicy → strict se lab_routeros_vlan convive com outra classe", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join(" ");
      if (q.includes("from device")) {
        return Promise.resolve([{ platform_id: "routeros" }]);
      }
      if (q.includes("from automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_cml_iosxe_vlan", inventory_name: "cml-lab" },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(resolverSodPolicy(tx, "dev-3", planVlan)).resolves.toBe("strict");
  });
});
