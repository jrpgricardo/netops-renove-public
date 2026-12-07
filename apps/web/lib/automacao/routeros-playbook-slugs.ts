/**
 * Slugs RouterOS lab. Simulador HTTP:8490 ≠ HW HTTPS:443 (T1271 / D-C-06
 * revisada). Hashes em deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md.
 * Launch HW exige sessão SC-134 — hoje BLOQUEADO sem formulário assinado.
 */

export const ROUTEROS_VLAN_PLAYBOOK_SLUGS = [
  "lab-routeros-vlan",
  "lab-routeros-vlan-rollback",
  "lab-routeros-vlan-hw",
  "lab-routeros-vlan-hw-rollback",
] as const;

export const ROUTEROS_VLAN_HW_PLAYBOOK_SLUGS = [
  "lab-routeros-vlan-hw",
  "lab-routeros-vlan-hw-rollback",
] as const;

export type RouterOsVlanPlaybookSlug = (typeof ROUTEROS_VLAN_PLAYBOOK_SLUGS)[number];

export function isRouterOsVlanPlaybookSlug(slug: string | null | undefined): slug is RouterOsVlanPlaybookSlug {
  return (
    typeof slug === "string"
    && (ROUTEROS_VLAN_PLAYBOOK_SLUGS as readonly string[]).includes(slug)
  );
}

export function isRouterOsVlanHwPlaybookSlug(slug: string | null | undefined): boolean {
  return (
    typeof slug === "string"
    && (ROUTEROS_VLAN_HW_PLAYBOOK_SLUGS as readonly string[]).includes(slug)
  );
}

/**
 * Fail-closed: comando vlan+routeros exige slug homologado conhecido.
 * Slug null/outro → playbook_nao_catalogado (não inventar JT).
 */
export function assertRouterOsPlaybookSlugHomologado(
  slug: string | null | undefined,
): { ok: true; slug: RouterOsVlanPlaybookSlug } | { ok: false; codigo: string } {
  if (!isRouterOsVlanPlaybookSlug(slug)) {
    return { ok: false, codigo: "playbook_nao_catalogado" };
  }
  return { ok: true, slug };
}
