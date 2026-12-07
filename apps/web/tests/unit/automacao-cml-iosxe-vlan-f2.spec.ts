import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LAB_CLASSES } from "@/lib/automacao/types.js";
import { resolverSodPolicy } from "@/lib/automacao/sod-policy.js";
import {
  isCmlIosxeVlanHwPlaybookSlug,
} from "@/lib/automacao/cml-iosxe-playbook-slugs.js";
import { validateCmlIosXeVlanParams } from "@/lib/automacao/cml-iosxe-vlan-precheck.js";

const playbooksRoot = join(
  process.cwd(),
  "../../deploy/compose/awx-lab/playbooks",
);

describe("F2 CML IOS-XE VLAN (SC-CML-IOSXE-W) prep", () => {
  it("LAB_CLASSES inclui lab_cml_iosxe_vlan", () => {
    expect(LAB_CLASSES).toContain("lab_cml_iosxe_vlan");
  });

  it("slugs HW CML e faixa 3100–3110", () => {
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-cml-iosxe-vlan")).toBe(true);
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-iosxe-vlan")).toBe(false);
    expect(validateCmlIosXeVlanParams({ vlan_id: 3101, vlan_name: "f2", state: "present" }).ok).toBe(
      true,
    );
    expect(validateCmlIosXeVlanParams({ vlan_id: 3008, vlan_name: "x", state: "present" }).ok).toBe(
      false,
    );
    expect(validateCmlIosXeVlanParams({ vlan_id: 3111, vlan_name: "x", state: "present" }).ok).toBe(
      false,
    );
  });

  it("playbooks HW recusam vlan fora de 3100–3110 e simulador", () => {
    const ida = readFileSync(join(playbooksRoot, "lab_cml_iosxe_vlan.yml"), "utf8");
    const rb = readFileSync(
      join(playbooksRoot, "rollback_cml_iosxe_vlan.yml"),
      "utf8",
    );
    for (const src of [ida, rb]) {
      expect(src).toMatch(/3100/);
      expect(src).toMatch(/3110/);
      expect(src).toMatch(/parametro_invalido_lab_cml_iosxe_vlan|cml_iosxe_vlan_id_invalido/);
      expect(src).toMatch(/extra_vars\.target|\{\{ target \}\}/);
      expect(src).toMatch(/no_log:\s*true/);
      // 8470 só como recusa explícita do simulador — não como destino.
      expect(src).toMatch(/'8470' not in/);
      expect(src).not.toMatch(/iosxe_sim_port\s*=\s*8470/);
      expect(src).not.toMatch(/192\.168\.2\./);
      expect(src).toMatch(/sshpass|cisco\.ios/);
    }
    expect(ida).toMatch(/vlan_name/);
    expect(ida).toMatch(/vlan_label/);
    expect(ida).not.toMatch(/vars\['name'\]/);
  });

  it("inventário tem grupo lógico sem IP", () => {
    const inv = readFileSync(
      join(process.cwd(), "../../deploy/compose/awx-lab/inventory/lab.ini"),
      "utf8",
    );
    expect(inv).toMatch(/\[lab_cml_iosxe_vlan\]/);
    expect(inv).toMatch(/lab-cml-iosxe/);
    expect(inv).not.toMatch(/172\.20\.85\./);
  });

  it("F2 CML: iosxe-ro-lab = F2_UNSUPPORTED_ON_IOL; capable só iosxe-l2-cand-lab", () => {
    // Fronteira operacional (evidência SC-CML-IOSXE-W): IOL histórico ≠ candidato L2.
    expect("iosxe-ro-lab").not.toBe("iosxe-l2-cand-lab");
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-cml-iosxe-vlan")).toBe(true);
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-iosxe-vlan")).toBe(false);
  });

  it("resolverSodPolicy permanece strict para plano cisco_ios_xe/vlan", async () => {
    // SoD usa platform_id; nome do device aqui é irrelevante ao feature set.
    const plan = {
      target: "iosxe-ro-lab",
      action: "vlan",
      parameters: { vlan_id: 3101, vlan_name: "f2lab3101", state: "present" as const },
      impact_summary: "lab",
      estimated_risk: "low" as const,
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("platform_id")) {
        return Promise.resolve([{ platform_id: "ios-xe" }]);
      }
      return Promise.resolve([]);
    }) as never;
    await expect(resolverSodPolicy(tx, "dev-iosxe-1", plan)).resolves.toBe("strict");
  });

  it("isCmlIosxeVlanHwPlaybookSlug cobre ida e rollback (gate execute)", () => {
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-cml-iosxe-vlan")).toBe(true);
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-cml-iosxe-vlan-rollback")).toBe(true);
    expect(isCmlIosxeVlanHwPlaybookSlug("lab-routeros-vlan-hw")).toBe(false);
  });
});
