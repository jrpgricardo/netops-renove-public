import { describe, expect, it } from "vitest";
import { matchRouterOsVlanIntent } from "../../lib/automacao/routeros-vlan-intent-match.js";
import { generateMockPlan } from "../../lib/automacao/pipeline.js";

const routerosDevice = {
  id: "dev-ros-1",
  name: "lab-ros",
  management_address: "192.0.2.50",
  validation_state: "validated",
  archived_at: null,
  platform_id: "routeros",
};

const SUCCESS_INTENT =
  "Criar vlan 3005 na bridge br-lab tagged ether2,ether3 untagged ether4 nome lab-vlan-3005";

describe("matchRouterOsVlanIntent (T1230)", () => {
  it("ignora plataformas que não são RouterOS", () => {
    expect(matchRouterOsVlanIntent(SUCCESS_INTENT, "cisco_ios_xe")).toEqual({
      status: "not_applicable",
    });
  });

  it("ignora intenção sem sinal VLAN em RouterOS", () => {
    expect(matchRouterOsVlanIntent("reiniciar interface uplink", "routeros")).toEqual({
      status: "not_applicable",
    });
  });

  it("produz parâmetros tipados bridge-vlan e encadeia validação", () => {
    const r = matchRouterOsVlanIntent(SUCCESS_INTENT, "mikrotik");
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.params).toEqual({
      bridge: "br-lab",
      vlan_id: 3005,
      state: "present",
      name: "lab-vlan-3005",
      tagged: ["ether2", "ether3"],
      untagged: ["ether4"],
    });
  });

  it("falha com routeros_vlan_id_invalido fora de 3000–3010", () => {
    const r = matchRouterOsVlanIntent(
      "Criar vlan 100 na bridge br-lab tagged ether2 nome lab-vlan",
      "routeros",
    );
    expect(r).toMatchObject({ status: "fail", codigo: "routeros_vlan_id_invalido" });
  });

  it("falha com bridge_vlan_ambigua quando há múltiplos vlan_id", () => {
    const r = matchRouterOsVlanIntent(
      "Criar vlan 3005 e vlan 3006 na bridge br-lab tagged ether2 nome lab",
      "routeros",
    );
    expect(r).toMatchObject({ status: "fail", codigo: "bridge_vlan_ambigua" });
  });

  it("falha com parametro_invalido quando present incompleto", () => {
    const r = matchRouterOsVlanIntent("Criar vlan 3005 na bridge br-lab", "routeros");
    expect(r).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_routeros_vlan",
    });
  });

  it("ignora token VLAN em 'bridge VLAN filtering' e aceita bridge explícita", () => {
    const r = matchRouterOsVlanIntent(
      "Criar vlan 3001 na bridge bridge-lab tagged ether2 nome lab-vlan-3001 com bridge VLAN filtering",
      "routeros",
    );
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.params).toEqual({
      bridge: "bridge-lab",
      vlan_id: 3001,
      state: "present",
      name: "lab-vlan-3001",
      tagged: ["ether2"],
      untagged: [],
    });
  });

  it("não trata 'VLAN' como bridge quando só há 'bridge VLAN filtering'", () => {
    const r = matchRouterOsVlanIntent("criar VLAN com bridge VLAN filtering", "routeros");
    expect(r.status).toBe("fail");
    if (r.status !== "fail") return;
    // Bridge ausente (não "VLAN") após filtrar o falso positivo de "bridge VLAN filtering".
    expect(["parametro_invalido_lab_routeros_vlan", "routeros_bridge_ausente"]).toContain(
      r.codigo,
    );
    expect(r.description.toLowerCase()).not.toMatch(/bridge[=:\s]+vlan\b/);
  });

  it("aceita absent mínimo (bridge + vlan_id)", () => {
    const r = matchRouterOsVlanIntent("Remover vlan 3001 da bridge br-lab", "routeros");
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.params).toMatchObject({
      bridge: "br-lab",
      vlan_id: 3001,
      state: "absent",
    });
  });

  it("misturar criar e remover é ambíguo", () => {
    const r = matchRouterOsVlanIntent(
      "Criar e remover vlan 3005 na bridge br-lab tagged ether2 nome lab-vlan-3005",
      "routeros",
    );
    expect(r).toMatchObject({ status: "fail", codigo: "bridge_vlan_ambigua" });
  });

  it("interface tagged inválida não vira parâmetro", () => {
    const r = matchRouterOsVlanIntent(
      "Criar vlan 3005 na bridge br-lab tagged ether2 nome lab-vlan-3005 untagged ***",
      "routeros",
    );
    expect(r).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_routeros_vlan",
    });
  });
});

describe("pipeline + matching RouterOS VLAN (T1230/T1232)", () => {
  it("preenche SafePlanParameters no plano quando matching ok", () => {
    const result = generateMockPlan(SUCCESS_INTENT, routerosDevice);
    expect(result.plan.parameters).toEqual({
      bridge: "br-lab",
      vlan_id: 3005,
      state: "present",
      name: "lab-vlan-3005",
      tagged: ["ether2", "ether3"],
      untagged: ["ether4"],
    });
    expect(result.conflicts.filter((c) => c.codigo)).toHaveLength(0);
    expect(result.plan.action).toContain("bridge-vlan");
  });

  it("emite conflito com codigo canônico e parameters vazios", () => {
    const result = generateMockPlan(
      "Criar vlan 2999 na bridge br-lab tagged ether2 nome x",
      routerosDevice,
    );
    expect(result.plan.parameters).toEqual({});
    expect(result.conflicts.some((c) => c.codigo === "routeros_vlan_id_invalido")).toBe(true);
    expect(result.conflicts.some((c) => c.severity === "error")).toBe(true);
  });

  it("não aplica matching em cisco mesmo com texto vlan", () => {
    const result = generateMockPlan(SUCCESS_INTENT, {
      ...routerosDevice,
      platform_id: "cisco_ios_xe",
    });
    expect(result.plan.parameters).toEqual({});
  });
});
