/**
 * Matching determinístico de intenção NL → parâmetros tipados bridge-vlan
 * (T1230 / ADR-0038). Sem LLM — só regras locais.
 *
 * Encadeia `validateRouterOsBridgeVlanParams` (pré-check estrutural W1).
 * Zero I/O de equipamento, AWX, token ou IP.
 */

import {
  normalizarPlataformaRouterOs,
  validateRouterOsBridgeVlanParams,
  type RouterOsBridgeVlanParams,
} from "./routeros-vlan-precheck.js";

const VLAN_SIGNAL_RE = /\b(?:vlan|bridge[\s_-]?vlan)\b/i;
const IFACE_TOKEN_RE = /^[A-Za-z0-9_.-]+$/;
const NAME_TOKEN_RE = /^[A-Za-z0-9_./-]+$/;

const ABSENT_RE = /\b(?:absent|remover|remova|apagar|apague|deletar|delete|excluir|exclua)\b/i;
const PRESENT_RE = /\b(?:present|criar|crie|adicionar|adicione|incluir|inclua|add)\b/i;

export type RouterOsVlanMatchOk = {
  status: "ok";
  params: RouterOsBridgeVlanParams;
};

export type RouterOsVlanMatchFail = {
  status: "fail";
  codigo: string;
  description: string;
};

export type RouterOsVlanMatchSkip = { status: "not_applicable" };

export type RouterOsVlanMatchResult =
  | RouterOsVlanMatchOk
  | RouterOsVlanMatchFail
  | RouterOsVlanMatchSkip;

function fail(codigo: string, description: string): RouterOsVlanMatchFail {
  return { status: "fail", codigo, description };
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function collectAll(re: RegExp, text: string, group = 1): string[] {
  const out: string[] = [];
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const copy = new RegExp(re.source, flags);
  for (const m of text.matchAll(copy)) {
    const raw = m[group];
    if (typeof raw === "string" && raw.trim().length > 0) out.push(raw.trim());
  }
  return out;
}

function parseIfaceList(raw: string): string[] | null {
  const parts = raw
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length < 1) return [];
  for (const p of parts) {
    if (!IFACE_TOKEN_RE.test(p) || p.length > 64) return null;
  }
  return parts;
}

function extractListField(intent: string, field: "tagged" | "untagged"): string[] | null | undefined {
  const re = new RegExp(
    `\\b${field}\\b\\s*[:=]?\\s*([^\\n;]+?)(?=\\s+\\b(?:untagged|tagged|bridge|vlan|nome|name|state|present|absent|remover|criar|adicionar)\\b|$)`,
    "i",
  );
  const m = intent.match(re);
  if (!m?.[1]) return undefined;
  return parseIfaceList(m[1]);
}

/**
 * Matching só quando plataforma RouterOS (normalizada) e intenção sinaliza VLAN.
 * Demais casos: `not_applicable` (pipeline mantém `parameters: {}`).
 */
export function matchRouterOsVlanIntent(
  intent: string,
  platformId: string | null | undefined,
): RouterOsVlanMatchResult {
  const platform = typeof platformId === "string" ? platformId : "";
  if (normalizarPlataformaRouterOs(platform) !== "routeros") {
    return { status: "not_applicable" };
  }

  const normalized = intent.trim();
  if (!VLAN_SIGNAL_RE.test(normalized)) {
    return { status: "not_applicable" };
  }

  const vlanIds = uniqueStrings(collectAll(/\bvlan[\s_-]*(?:id)?[\s:=#]*(\d{1,4})\b/gi, normalized)).map(
    (s) => Number.parseInt(s, 10),
  );
  if (vlanIds.length > 1) {
    return fail(
      "bridge_vlan_ambigua",
      "bridge_vlan_ambigua: a intenção cita mais de um vlan_id; refine para um único ID.",
    );
  }

  // "bridge VLAN filtering" captura "VLAN" — não é nome de bridge.
  const bridges = uniqueStrings(
    collectAll(/\bbridge\b[\s:=]+([A-Za-z0-9_.-]+)/gi, normalized).filter(
      (b) => b.toLowerCase() !== "vlan",
    ),
  );
  if (bridges.length > 1) {
    return fail(
      "bridge_vlan_ambigua",
      "bridge_vlan_ambigua: a intenção cita mais de uma bridge; refine para um único alvo.",
    );
  }

  const names = uniqueStrings([
    ...collectAll(/\bnome\b[\s:=]+([A-Za-z0-9_./-]+)/gi, normalized),
    ...collectAll(/\bname\b[\s:=]+([A-Za-z0-9_./-]+)/gi, normalized),
  ]);
  if (names.length > 1) {
    return fail(
      "bridge_vlan_ambigua",
      "bridge_vlan_ambigua: a intenção cita mais de um nome de VLAN; refine para um único nome.",
    );
  }
  if (names.length === 1 && names[0] && !NAME_TOKEN_RE.test(names[0])) {
    return fail(
      "parametro_invalido_lab_routeros_vlan",
      "parametro_invalido_lab_routeros_vlan: nome de VLAN com formato inválido.",
    );
  }

  const wantsAbsent = ABSENT_RE.test(normalized);
  const wantsPresent = PRESENT_RE.test(normalized);
  if (wantsAbsent && wantsPresent) {
    return fail(
      "bridge_vlan_ambigua",
      "bridge_vlan_ambigua: a intenção mistura criar/present e remover/absent.",
    );
  }
  const state: "present" | "absent" = wantsAbsent ? "absent" : "present";

  const tagged = extractListField(normalized, "tagged");
  if (tagged === null) {
    return fail(
      "parametro_invalido_lab_routeros_vlan",
      "parametro_invalido_lab_routeros_vlan: lista tagged inválida.",
    );
  }
  const untagged = extractListField(normalized, "untagged");
  if (untagged === null) {
    return fail(
      "parametro_invalido_lab_routeros_vlan",
      "parametro_invalido_lab_routeros_vlan: lista untagged inválida.",
    );
  }

  const candidate: Record<string, unknown> = {
    state,
  };
  if (bridges[0]) candidate.bridge = bridges[0];
  if (vlanIds.length === 1) candidate.vlan_id = vlanIds[0];
  if (names[0]) candidate.name = names[0];
  if (tagged !== undefined) candidate.tagged = tagged;
  if (untagged !== undefined) candidate.untagged = untagged;

  const validated = validateRouterOsBridgeVlanParams(candidate);
  if (!validated.ok) {
    return fail(
      validated.codigo,
      `${validated.codigo}: parâmetros bridge-vlan inválidos ou incompletos após matching.`,
    );
  }

  return { status: "ok", params: validated.value };
}
