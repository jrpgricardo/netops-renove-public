/**
 * Slugs CML IOS-XE VLAN HW (F2 · SC-CML-IOSXE-W).
 * Distintos do simulador HTTP `lab-iosxe-vlan` (ADR-0036).
 * Hashes: deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md.
 */

export const CML_IOSXE_VLAN_HW_PLAYBOOK_SLUGS = [
  "lab-cml-iosxe-vlan",
  "lab-cml-iosxe-vlan-rollback",
] as const;

/** Alias histórico Agent B. */
export const CML_IOSXE_VLAN_PLAYBOOK_SLUGS = CML_IOSXE_VLAN_HW_PLAYBOOK_SLUGS;

export type CmlIosxeVlanHwPlaybookSlug =
  (typeof CML_IOSXE_VLAN_HW_PLAYBOOK_SLUGS)[number];

export type CmlIosXeVlanPlaybookSlug = CmlIosxeVlanHwPlaybookSlug;

export function isCmlIosxeVlanHwPlaybookSlug(
  slug: string | null | undefined,
): boolean {
  return (
    typeof slug === "string"
    && (CML_IOSXE_VLAN_HW_PLAYBOOK_SLUGS as readonly string[]).includes(slug)
  );
}

export function isCmlIosXeVlanPlaybookSlug(
  slug: string | null | undefined,
): slug is CmlIosXeVlanPlaybookSlug {
  return isCmlIosxeVlanHwPlaybookSlug(slug);
}

export function assertCmlIosXePlaybookSlugHomologado(
  slug: string | null | undefined,
): { ok: true; slug: CmlIosXeVlanPlaybookSlug } | { ok: false; codigo: string } {
  if (!isCmlIosXeVlanPlaybookSlug(slug)) {
    return { ok: false, codigo: "playbook_nao_catalogado" };
  }
  return { ok: true, slug };
}
