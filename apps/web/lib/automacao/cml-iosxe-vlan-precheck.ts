/**
 * Pré-check estrutural CML IOS-XE VLAN (F2 / D-CML-06).
 * Faixa exclusiva 3100–3110 — sem overlap RouterOS 3000–3010.
 *
 * T1392: rótulo canônico = `vlan_name` (nunca `name` em extra_vars —
 * `name` é reservado no Ansible e gerava warning no playbook HW).
 * Aceita `name` legado só na entrada e normaliza para `vlan_name`.
 */

export const CML_IOSXE_VLAN_ID_MIN = 3100;
export const CML_IOSXE_VLAN_ID_MAX = 3110;

const NAME_RE = /^[A-Za-z0-9_./-]+$/;
const MAX_NAME_LEN = 64;

export type CmlIosXeVlanParams = {
  vlan_id: number;
  state: "present" | "absent";
  vlan_name?: string;
};

export type CmlIosXeVlanValidateOk = { ok: true; value: CmlIosXeVlanParams };
export type CmlIosXeVlanValidateFail = { ok: false; codigo: string };
export type CmlIosXeVlanValidateResult = CmlIosXeVlanValidateOk | CmlIosXeVlanValidateFail;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizarPlataformaCiscoIosXe(platformId: string): string {
  if (platformId === "ios-xe" || platformId === "cisco_ios_xe" || platformId === "cisco") {
    return "cisco_ios_xe";
  }
  return platformId;
}

export function isCmlIosxeVlanCommand(commandClass: string, platformId: string): boolean {
  return (
    commandClass === "vlan"
    && normalizarPlataformaCiscoIosXe(platformId) === "cisco_ios_xe"
  );
}

function validarRotuloVlan(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length < 1 || raw.length > MAX_NAME_LEN) {
    return null;
  }
  if (!NAME_RE.test(raw)) return null;
  return raw;
}

export function validateCmlIosXeVlanParams(params: unknown): CmlIosXeVlanValidateResult {
  if (!isPlainObject(params)) {
    return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
  }

  // `name` legado aceito só na entrada; saída canônica = vlan_name (T1392).
  const allowed = new Set(["vlan_id", "state", "vlan_name", "name"]);
  for (const key of Object.keys(params)) {
    if (!allowed.has(key)) {
      return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
    }
  }

  const vlanRaw = params.vlan_id;
  if (typeof vlanRaw !== "number" || !Number.isInteger(vlanRaw)) {
    return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
  }
  if (vlanRaw < CML_IOSXE_VLAN_ID_MIN || vlanRaw > CML_IOSXE_VLAN_ID_MAX) {
    return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
  }

  const stateRaw = params.state;
  const state =
    stateRaw === undefined || stateRaw === null
      ? "present"
      : stateRaw === "present" || stateRaw === "absent"
        ? stateRaw
        : null;
  if (!state) {
    return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
  }

  let vlan_name: string | undefined;
  if (state === "present") {
    const fromCanonical = validarRotuloVlan(params.vlan_name);
    const fromLegacy = validarRotuloVlan(params.name);
    if (params.vlan_name !== undefined && params.name !== undefined) {
      if (fromCanonical === null || fromLegacy === null || fromCanonical !== fromLegacy) {
        return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
      }
    }
    const resolved = fromCanonical ?? fromLegacy;
    if (resolved === null) {
      return { ok: false, codigo: "parametro_invalido_lab_cml_iosxe_vlan" };
    }
    vlan_name = resolved;
  }

  if (state === "present" && vlan_name !== undefined) {
    return { ok: true, value: { vlan_id: vlanRaw, state, vlan_name } };
  }
  return { ok: true, value: { vlan_id: vlanRaw, state } };
}

export function validateCmlIosXeVlanPlanParameters(
  parameters: unknown,
): CmlIosXeVlanValidateResult {
  return validateCmlIosXeVlanParams(parameters);
}

/**
 * T1392 — garante que extra_vars AWX nunca carreguem `name` (reservado Ansible).
 * Mapeia `name` legado → `vlan_name` e remove a chave legada.
 */
export function sanitizeCmlIosXeExtraVars(
  extraVars: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...extraVars };
  if (out.vlan_name === undefined && typeof out.name === "string") {
    out.vlan_name = out.name;
  }
  delete out.name;
  return out;
}
