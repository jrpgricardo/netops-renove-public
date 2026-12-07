import { describe, expect, it } from "vitest";
import {
  CML_IOSXE_VLAN_ID_MAX,
  CML_IOSXE_VLAN_ID_MIN,
  isCmlIosxeVlanCommand,
  normalizarPlataformaCiscoIosXe,
  sanitizeCmlIosXeExtraVars,
  validateCmlIosXeVlanParams,
  validateCmlIosXeVlanPlanParameters,
} from "../../lib/automacao/cml-iosxe-vlan-precheck.js";
import {
  assertCmlIosXePlaybookSlugHomologado,
  isCmlIosXeVlanPlaybookSlug,
  isCmlIosxeVlanHwPlaybookSlug,
} from "../../lib/automacao/cml-iosxe-playbook-slugs.js";
import { LAB_CLASSES } from "../../lib/automacao/types.js";

describe("cml-iosxe-vlan-precheck (D-CML-06)", () => {
  it("LAB_CLASSES inclui lab_cml_iosxe_vlan", () => {
    expect(LAB_CLASSES).toContain("lab_cml_iosxe_vlan");
  });

  it("normalizarPlataformaCiscoIosXe cobre aliases", () => {
    expect(normalizarPlataformaCiscoIosXe("ios-xe")).toBe("cisco_ios_xe");
    expect(normalizarPlataformaCiscoIosXe("cisco")).toBe("cisco_ios_xe");
    expect(normalizarPlataformaCiscoIosXe("routeros")).toBe("routeros");
  });

  it("isCmlIosxeVlanCommand reconhece cisco_ios_xe / ios-xe + vlan", () => {
    expect(isCmlIosxeVlanCommand("vlan", "cisco_ios_xe")).toBe(true);
    expect(isCmlIosxeVlanCommand("vlan", "ios-xe")).toBe(true);
    expect(isCmlIosxeVlanCommand("vlan", "cisco")).toBe(true);
    expect(isCmlIosxeVlanCommand("vlan", "routeros")).toBe(false);
    expect(isCmlIosxeVlanCommand("backup", "ios-xe")).toBe(false);
  });

  it("slugs HW homologados e assert fail-closed", () => {
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-cml-iosxe-vlan")).toBe(true);
    expect(isCmlIosXeVlanPlaybookSlug("lab-cml-iosxe-vlan-rollback")).toBe(true);
    expect(isCmlIosXeVlanPlaybookSlug("lab-iosxe-vlan")).toBe(false);
    expect(assertCmlIosXePlaybookSlugHomologado("lab-cml-iosxe-vlan")).toEqual({
      ok: true,
      slug: "lab-cml-iosxe-vlan",
    });
    expect(assertCmlIosXePlaybookSlugHomologado("lab-iosxe-vlan")).toEqual({
      ok: false,
      codigo: "playbook_nao_catalogado",
    });
    expect(assertCmlIosXePlaybookSlugHomologado(null).ok).toBe(false);
  });

  it("recusa vlan_id fora de 3100–3110 e shapes inválidos", () => {
    expect(validateCmlIosXeVlanParams({ vlan_id: 3099, vlan_name: "lab" })).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
    expect(validateCmlIosXeVlanParams({ vlan_id: 3111, vlan_name: "lab" })).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
    expect(validateCmlIosXeVlanParams({ vlan_id: 3001, vlan_name: "lab" })).toEqual({
      ok: false,
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
    });
    expect(validateCmlIosXeVlanParams(null).ok).toBe(false);
    expect(validateCmlIosXeVlanParams([]).ok).toBe(false);
    expect(
      validateCmlIosXeVlanParams({ vlan_id: 3101, vlan_name: "lab", extra: 1 }).ok,
    ).toBe(false);
    expect(validateCmlIosXeVlanParams({ vlan_id: "3101", vlan_name: "lab" }).ok).toBe(
      false,
    );
    expect(validateCmlIosXeVlanParams({ vlan_id: 3101.5, vlan_name: "lab" }).ok).toBe(
      false,
    );
    expect(validateCmlIosXeVlanParams({ vlan_id: 3101, state: "weird" }).ok).toBe(false);
    expect(validateCmlIosXeVlanParams({ vlan_id: 3101, vlan_name: "" }).ok).toBe(false);
    expect(
      validateCmlIosXeVlanParams({ vlan_id: 3101, vlan_name: "bad name!" }).ok,
    ).toBe(false);
  });

  it("aceita faixa lab inclusive e wrapper de plano", () => {
    const ok = validateCmlIosXeVlanParams({
      vlan_id: CML_IOSXE_VLAN_ID_MIN,
      vlan_name: "vlan-lab-min",
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.value.vlan_id).toBe(3100);
    expect(ok.value.vlan_name).toBe("vlan-lab-min");
    expect(ok.value).not.toHaveProperty("name");

    const okMax = validateCmlIosXeVlanParams({
      vlan_id: CML_IOSXE_VLAN_ID_MAX,
      vlan_name: "vlan-lab-max",
      state: "absent",
    });
    expect(okMax.ok).toBe(true);

    const viaPlan = validateCmlIosXeVlanPlanParameters({
      vlan_id: 3105,
      vlan_name: "via-plan",
      state: "present",
    });
    expect(viaPlan.ok).toBe(true);
  });

  it("T1392: name legado normaliza para vlan_name; sanitize remove name", () => {
    const legacy = validateCmlIosXeVlanParams({
      vlan_id: 3101,
      name: "f2lab3101",
      state: "present",
    });
    expect(legacy).toEqual({
      ok: true,
      value: { vlan_id: 3101, state: "present", vlan_name: "f2lab3101" },
    });

    const conflict = validateCmlIosXeVlanParams({
      vlan_id: 3101,
      name: "a",
      vlan_name: "b",
      state: "present",
    });
    expect(conflict.ok).toBe(false);

    const sanitized = sanitizeCmlIosXeExtraVars({
      vlan_id: 3101,
      name: "legacy",
      state: "present",
      target: "x",
    });
    expect(sanitized.vlan_name).toBe("legacy");
    expect(sanitized).not.toHaveProperty("name");
    expect(sanitized.target).toBe("x");
  });
});
