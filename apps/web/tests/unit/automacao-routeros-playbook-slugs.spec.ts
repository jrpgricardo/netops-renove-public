import { describe, expect, it } from "vitest";
import {
  assertRouterOsPlaybookSlugHomologado,
  isRouterOsVlanHwPlaybookSlug,
  isRouterOsVlanPlaybookSlug,
  ROUTEROS_VLAN_HW_PLAYBOOK_SLUGS,
  ROUTEROS_VLAN_PLAYBOOK_SLUGS,
} from "@/lib/automacao/routeros-playbook-slugs.js";

describe("ROUTEROS_VLAN_PLAYBOOK_SLUGS (sim + T1271 HW)", () => {
  it("declara ida/rollback do simulador e da variante HW", () => {
    expect(ROUTEROS_VLAN_PLAYBOOK_SLUGS).toEqual([
      "lab-routeros-vlan",
      "lab-routeros-vlan-rollback",
      "lab-routeros-vlan-hw",
      "lab-routeros-vlan-hw-rollback",
    ]);
    expect(ROUTEROS_VLAN_HW_PLAYBOOK_SLUGS).toEqual([
      "lab-routeros-vlan-hw",
      "lab-routeros-vlan-hw-rollback",
    ]);
  });

  it("aceita slugs conhecidos e recusa iosxe", () => {
    expect(isRouterOsVlanPlaybookSlug("lab-routeros-vlan")).toBe(true);
    expect(isRouterOsVlanHwPlaybookSlug("lab-routeros-vlan-hw")).toBe(true);
    expect(isRouterOsVlanHwPlaybookSlug("lab-routeros-vlan")).toBe(false);
    expect(isRouterOsVlanPlaybookSlug("lab-iosxe-vlan")).toBe(false);
    expect(assertRouterOsPlaybookSlugHomologado(null)).toEqual({
      ok: false,
      codigo: "playbook_nao_catalogado",
    });
    expect(assertRouterOsPlaybookSlugHomologado("lab-routeros-vlan-hw")).toEqual({
      ok: true,
      slug: "lab-routeros-vlan-hw",
    });
  });
});
