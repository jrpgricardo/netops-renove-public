/**
 * Matching determinístico NL → parâmetros VLAN CML IOS-XE (F2 / SC-CML-IOSXE-W).
 * Sem LLM. Faixa 3100–3110 via validateCmlIosXeVlanParams.
 * T1392: saída canônica usa `vlan_name` (não `name`).
 */

import { validateCmlIosXeVlanParams } from "./cml-iosxe-vlan-precheck.js";

const VLAN_SIGNAL_RE = /\bvlan\b/i;
const ABSENT_RE = /\b(?:absent|remover|remova|apagar|apague|deletar|delete|excluir|exclua)\b/i;
const PRESENT_RE = /\b(?:present|criar|crie|adicionar|adicione|incluir|inclua|add)\b/i;
const VLAN_ID_RE = /\bvlan(?:_id)?\s*[:=]?\s*(\d{1,4})\b/gi;
const NAME_RE = /\b(?:nome|name|vlan_name)\s*[:=]?\s*([A-Za-z0-9_./-]{1,64})\b/gi;

function citados(intent: string, re: RegExp): string[] {
  return [...new Set([...intent.matchAll(re)].map((m) => m[1]).filter((s): s is string => Boolean(s)))];
}

export type CmlIosXeVlanMatchResult =
  | { status: "ok"; params: { vlan_id: number; state: "present" | "absent"; vlan_name?: string } }
  | { status: "fail"; codigo: string; description: string }
  | { status: "not_applicable" };

function plataformaIosXe(platformId: string | null | undefined): boolean {
  return platformId === "ios-xe" || platformId === "cisco_ios_xe";
}

export function matchCmlIosXeVlanIntent(
  intent: string,
  platformId: string | null | undefined,
): CmlIosXeVlanMatchResult {
  if (!plataformaIosXe(platformId)) return { status: "not_applicable" };
  if (!VLAN_SIGNAL_RE.test(intent)) return { status: "not_applicable" };

  const ids = citados(intent, VLAN_ID_RE);
  if (ids.length > 1) {
    return {
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
      description: "Intenção VLAN CML IOS-XE cita mais de um vlan_id.",
    };
  }
  if (ids.length === 0) {
    return {
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
      description: "Intenção VLAN CML IOS-XE sem vlan_id explícito.",
    };
  }
  const vlan_id = Number(ids[0]);
  const absent = ABSENT_RE.test(intent);
  const present = PRESENT_RE.test(intent);
  if (absent && present) {
    return {
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
      description: "Intenção VLAN CML IOS-XE mistura criar e remover.",
    };
  }
  const state: "present" | "absent" = absent ? "absent" : "present";
  const names = citados(intent, NAME_RE);
  if (names.length > 1) {
    return {
      status: "fail",
      codigo: "parametro_invalido_lab_cml_iosxe_vlan",
      description: "Intenção VLAN CML IOS-XE cita mais de um nome.",
    };
  }
  const raw: Record<string, unknown> = { vlan_id, state };
  if (names[0]) raw.vlan_name = names[0];

  const validated = validateCmlIosXeVlanParams(raw);
  if (!validated.ok) {
    return {
      status: "fail",
      codigo: validated.codigo,
      description: "Parâmetros VLAN CML IOS-XE inválidos na intenção.",
    };
  }
  return { status: "ok", params: validated.value };
}
