import { describe, expect, it } from "vitest";
import { matchCmlIosXeVlanIntent } from "../../lib/automacao/cml-iosxe-vlan-intent-match.js";

describe("matchCmlIosXeVlanIntent", () => {
  it("not_applicable fora de ios-xe / sem sinal vlan", () => {
    expect(matchCmlIosXeVlanIntent("criar vlan 3101", "routeros").status).toBe(
      "not_applicable",
    );
    expect(matchCmlIosXeVlanIntent("reiniciar interface", "ios-xe").status).toBe(
      "not_applicable",
    );
  });

  it("ok present com vlan_id e nome na faixa", () => {
    const r = matchCmlIosXeVlanIntent(
      "Criar vlan 3101 nome f2lab3101 state present",
      "ios-xe",
    );
    expect(r).toEqual({
      status: "ok",
      params: { vlan_id: 3101, state: "present", vlan_name: "f2lab3101" },
    });
  });

  it("ok absent", () => {
    const r = matchCmlIosXeVlanIntent("Remover vlan 3105 nome lab", "cisco_ios_xe");
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.params.state).toBe("absent");
    expect(r.params.vlan_id).toBe(3105);
  });

  it("fail quando a frase mistura criar e remover", () => {
    const r = matchCmlIosXeVlanIntent("criar e remover vlan 3101", "ios-xe");
    expect(r).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
  });

  it("fail sem vlan_id ou fora da faixa", () => {
    expect(matchCmlIosXeVlanIntent("criar vlan nome x", "ios-xe")).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
    expect(matchCmlIosXeVlanIntent("criar vlan 3001 nome x", "ios-xe")).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
  });

  it("fail quando a frase cita dois vlan_id ou dois nomes", () => {
    expect(matchCmlIosXeVlanIntent("criar vlan 3100 e vlan 3101", "ios-xe")).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
    expect(
      matchCmlIosXeVlanIntent("criar vlan 3101 nome alpha e nome beta", "ios-xe"),
    ).toMatchObject({
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
  });
});
