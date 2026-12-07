/**
 * Pré-check estrutural RouterOS VLAN (ADR-0038 / D-7-05 B, D-7-09, D-7-10).
 *
 * Apenas validação de forma e faixa — **sem** conexão REST, TLS, AWX ou RB5009.
 * Probes de acesso/host identity ficam para waves posteriores com auth HW.
 */

export const ROUTEROS_VLAN_ID_MIN = 3000;
export const ROUTEROS_VLAN_ID_MAX = 3010;

const BRIDGE_IFACE_RE = /^[A-Za-z0-9_.-]+$/;
const NAME_RE = /^[A-Za-z0-9_./-]+$/;
const MAX_IFACES = 16;
const MAX_NAME_LEN = 64;

export type RouterOsBridgeVlanParams = {
  bridge: string;
  vlan_id: number;
  state: "present" | "absent";
  name?: string;
  tagged?: string[];
  untagged?: string[];
  comment?: string;
};

export type RouterOsVlanValidateOk = { ok: true; value: RouterOsBridgeVlanParams };
export type RouterOsVlanValidateFail = { ok: false; codigo: string };
export type RouterOsVlanValidateResult = RouterOsVlanValidateOk | RouterOsVlanValidateFail;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validIfaceList(
  value: unknown,
  { requiredNonEmpty }: { requiredNonEmpty: boolean },
): string[] | null {
  if (value === undefined || value === null) {
    return requiredNonEmpty ? null : [];
  }
  if (!Array.isArray(value) || value.length > MAX_IFACES) return null;
  if (requiredNonEmpty && value.length < 1) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length < 1 || item.length > MAX_NAME_LEN) return null;
    if (!BRIDGE_IFACE_RE.test(item)) return null;
    out.push(item);
  }
  return out;
}

/**
 * Normalização local de plataforma (espelha vendor-limits; sem import circular).
 */
export function normalizarPlataformaRouterOs(platformId: string): string {
  if (platformId === "mikrotik" || platformId === "mikrotik_routeros" || platformId === "routeros") {
    return "routeros";
  }
  return platformId;
}

export function isRouterOsVlanCommand(commandClass: string, platformId: string): boolean {
  return commandClass === "vlan" && normalizarPlataformaRouterOs(platformId) === "routeros";
}

export function validateRouterOsBridgeVlanParams(params: unknown): RouterOsVlanValidateResult {
  if (!isPlainObject(params)) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  const allowed = new Set([
    "bridge",
    "vlan_id",
    "state",
    "name",
    "tagged",
    "untagged",
    "comment",
  ]);
  for (const key of Object.keys(params)) {
    if (!allowed.has(key)) {
      return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
    }
  }

  const bridge = params.bridge;
  if (typeof bridge !== "string" || bridge.trim().length < 1) {
    return { ok: false, codigo: "routeros_bridge_ausente" };
  }
  const bridgeTrim = bridge.trim();
  if (bridgeTrim.length > MAX_NAME_LEN || !BRIDGE_IFACE_RE.test(bridgeTrim)) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  const vlanId = params.vlan_id;
  if (typeof vlanId !== "number" || !Number.isInteger(vlanId)) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }
  if (vlanId < ROUTEROS_VLAN_ID_MIN || vlanId > ROUTEROS_VLAN_ID_MAX) {
    return { ok: false, codigo: "routeros_vlan_id_invalido" };
  }

  const state = params.state;
  if (state !== "present" && state !== "absent") {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  let name: string | undefined;
  if (params.name !== undefined) {
    if (typeof params.name !== "string" || params.name.length < 1 || params.name.length > MAX_NAME_LEN) {
      return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
    }
    if (!NAME_RE.test(params.name)) {
      return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
    }
    name = params.name;
  }

  const tagged = validIfaceList(params.tagged, { requiredNonEmpty: state === "present" });
  if (tagged === null) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  const untagged = validIfaceList(params.untagged, { requiredNonEmpty: false });
  if (untagged === null) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  if (state === "present" && !name) {
    return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
  }

  if (params.comment !== undefined) {
    if (typeof params.comment !== "string" || params.comment.length > 128) {
      return { ok: false, codigo: "parametro_invalido_lab_routeros_vlan" };
    }
  }

  const value: RouterOsBridgeVlanParams = {
    bridge: bridgeTrim,
    vlan_id: vlanId,
    state,
    tagged,
    untagged,
  };
  if (name !== undefined) value.name = name;
  if (typeof params.comment === "string") value.comment = params.comment;

  return { ok: true, value };
}

export function validateRouterOsVlanPlanParameters(
  parameters: Record<string, unknown>,
): RouterOsVlanValidateResult {
  return validateRouterOsBridgeVlanParams(parameters);
}
