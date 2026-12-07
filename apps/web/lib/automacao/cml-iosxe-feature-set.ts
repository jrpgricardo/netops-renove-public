/**
 * Compatibilidade F2 CML IOS-XE VLAN (SC-CML-IOSXE-W) vs feature set do nó.
 *
 * Fail-closed: desconhecido ou IOL-XE sem L2 VLAN → bloqueia launch do
 * playbook HW `lab-cml-iosxe-vlan*`. Não cobre RouterOS/Forti/simuladores.
 *
 * Homologação positiva: tag de dispositivo `cml_iosxe_vlan_l2_capable`
 * (após prova RO de CLI `show vlan` / `vlan` no nó). IOL nunca é capable
 * para este playbook mesmo com tag (marcadores IOL / tag IOL / unsupported
 * prevalecem sobre capable).
 *
 * Catálogo / política:
 * - Este módulo **só lê** tags e discovery — **nunca** grava, infere nem
 *   auto-tagueia `cml_iosxe_vlan_l2_capable` (nem nenhuma outra tag).
 * - Capable só entra no device por homologação humana com evidência RO
 *   (T1377). Sem capable comprovado → `feature_set_desconhecido`.
 * - Binding `lab_cml_iosxe_vlan` + WRITE não basta: o precheck HW exige
 *   `avaliarFeatureSetCmlIosxeVlan` ok antes do launch.
 */

export const CML_IOSXE_VLAN_L2_CAPABLE_TAG = "cml_iosxe_vlan_l2_capable";
export const CML_IOSXE_FEATURE_SET_IOL_TAG = "feature_set:iol-xe";
export const CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG = "cml_iosxe_vlan_l2_unsupported";

export const CODIGO_FEATURE_SET_NAO_SUPORTA = "feature_set_nao_suporta_operacao";

export type CmlIosxeFeatureSetInput = {
  /** Tags do device (metadata). */
  tags: readonly string[] | null | undefined;
  /** `discovery_result.reported_model` mais recente (pode ser null). */
  reportedModel: string | null | undefined;
  /** `discovery_result.os_version` mais recente (pode ser null). */
  osVersion: string | null | undefined;
};

export type CmlIosxeFeatureSetResult =
  | { ok: true; reason: "capable_tag" }
  | { ok: false; codigo: typeof CODIGO_FEATURE_SET_NAO_SUPORTA; reason: string };

/** Detecta marcadores IOL / IOL-XE em model/OS (case-insensitive). */
export function detectarMarcadoresIolXe(
  reportedModel: string | null | undefined,
  osVersion: string | null | undefined,
): boolean {
  const blob = `${reportedModel ?? ""} ${osVersion ?? ""}`.toLowerCase();
  if (blob.trim().length === 0) return false;
  // IOL-XE, IOL XE, Cisco IOL, "iolxe"
  return (
    /\biol[\s_-]*xe\b/.test(blob)
    || /\biolxe\b/.test(blob)
    || /\bcisco\s+iol\b/.test(blob)
  );
}

export function tagsIndicamIolOuVlanUnsupported(
  tags: readonly string[] | null | undefined,
): boolean {
  const t = tags ?? [];
  return (
    t.includes(CML_IOSXE_FEATURE_SET_IOL_TAG)
    || t.includes(CML_IOSXE_VLAN_L2_UNSUPPORTED_TAG)
  );
}

/**
 * Avalia se o nó pode receber launch do playbook HW VLAN CML.
 * - IOL / unsupported tag / marcadores IOL → bloqueado
 * - sem tag capable → bloqueado (desconhecido)
 * - tag capable e sem IOL → permitido
 */
export function avaliarFeatureSetCmlIosxeVlan(
  input: CmlIosxeFeatureSetInput,
): CmlIosxeFeatureSetResult {
  if (tagsIndicamIolOuVlanUnsupported(input.tags)) {
    return {
      ok: false,
      codigo: CODIGO_FEATURE_SET_NAO_SUPORTA,
      reason: "tag_iol_ou_unsupported",
    };
  }
  if (detectarMarcadoresIolXe(input.reportedModel, input.osVersion)) {
    return {
      ok: false,
      codigo: CODIGO_FEATURE_SET_NAO_SUPORTA,
      reason: "discovery_iol_marker",
    };
  }
  const tags = input.tags ?? [];
  if (tags.includes(CML_IOSXE_VLAN_L2_CAPABLE_TAG)) {
    return { ok: true, reason: "capable_tag" };
  }
  return {
    ok: false,
    codigo: CODIGO_FEATURE_SET_NAO_SUPORTA,
    reason: "feature_set_desconhecido",
  };
}
