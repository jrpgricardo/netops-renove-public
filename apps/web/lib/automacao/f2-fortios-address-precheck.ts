/**
 * Pré-check estrutural F2 FortiOS address_object (SC-FTG-W).
 * Valida shape declarado — sem inventar policy/VDOM/interface/IP de appliance.
 */

/** Prefixo lab obrigatório no nome do address object. */
export const F2_FORTIOS_ADDRESS_NAME_PREFIX = "netops-lab-";

const NAME_RE = /^netops-lab-[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const SUBNET_RE =
  /^(?:\d{1,3}\.){3}\d{1,3}\/(?:[0-9]|[12][0-9]|3[0-2])$/;
const IP_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

/** Campos de escrita fora do escopo address_object neste gate F2. */
const CAMPOS_PROIBIDOS = new Set([
  "policy",
  "policyid",
  "firewall_policy",
  "nat",
  "route",
  "static_route",
  "interface",
  "srcintf",
  "dstintf",
  "vdom",
  "vdoms",
]);

/** Object types permitidos no lab Address Object (simulador + HW). */
export const F2_FORTIOS_ADDRESS_TYPES_PERMITIDOS = ["ipmask"] as const;

/**
 * Prefixos RFC5737 / documentação — preferidos para laboratório
 * (não são IPs de bancada).
 */
export const F2_FORTIOS_LAB_DOC_PREFIXES = [
  "192.0.2.",
  "198.51.100.",
  "203.0.113.",
] as const;

export type F2FortiosAddressParams = {
  name: string;
  state: "present" | "absent";
  type?: (typeof F2_FORTIOS_ADDRESS_TYPES_PERMITIDOS)[number];
  subnet?: string;
  ip?: string;
};

export type F2FortiosAddressValidateOk = {
  ok: true;
  value: F2FortiosAddressParams;
};
export type F2FortiosAddressValidateFail = { ok: false; codigo: string };
export type F2FortiosAddressValidateResult =
  | F2FortiosAddressValidateOk
  | F2FortiosAddressValidateFail;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function octetOk(part: string): boolean {
  if (!/^\d{1,3}$/.test(part)) return false;
  const n = Number(part);
  return n >= 0 && n <= 255;
}

function ipLiteralOk(raw: string): boolean {
  if (!IP_RE.test(raw)) return false;
  return raw.split(".").every(octetOk);
}

function subnetOk(raw: string): boolean {
  if (!SUBNET_RE.test(raw)) return false;
  const [ip] = raw.split("/");
  return typeof ip === "string" && ipLiteralOk(ip);
}

/**
 * Valida parâmetros de address_object lab.
 * Create (`present`) exige `subnet` ou `ip` declarado — nunca inventado.
 */
export function validateF2FortiosAddressParams(
  params: unknown,
): F2FortiosAddressValidateResult {
  if (!isPlainObject(params)) {
    return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
  }

  const allowed = new Set(["name", "state", "type", "subnet", "ip"]);
  for (const key of Object.keys(params)) {
    if (CAMPOS_PROIBIDOS.has(key.toLowerCase())) {
      return { ok: false, codigo: "f2_fortios_operacao_nao_permitida" };
    }
    if (!allowed.has(key)) {
      return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
    }
  }

  const nameRaw = params.name;
  if (typeof nameRaw !== "string" || !NAME_RE.test(nameRaw)) {
    return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
  }
  if (!nameRaw.startsWith(F2_FORTIOS_ADDRESS_NAME_PREFIX)) {
    return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
  }

  const stateRaw = params.state;
  const state =
    stateRaw === undefined || stateRaw === null
      ? "present"
      : stateRaw === "present" || stateRaw === "absent"
        ? stateRaw
        : null;
  if (!state) {
    return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
  }

  let type: F2FortiosAddressParams["type"] | undefined;
  if (params.type !== undefined) {
    if (
      typeof params.type !== "string" ||
      !(F2_FORTIOS_ADDRESS_TYPES_PERMITIDOS as readonly string[]).includes(
        params.type,
      )
    ) {
      return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
    }
    type = params.type as F2FortiosAddressParams["type"];
  }

  let subnet: string | undefined;
  let ip: string | undefined;

  if (params.subnet !== undefined) {
    if (typeof params.subnet !== "string" || !subnetOk(params.subnet)) {
      return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
    }
    subnet = params.subnet;
  }
  if (params.ip !== undefined) {
    if (typeof params.ip !== "string" || !ipLiteralOk(params.ip)) {
      return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
    }
    ip = params.ip;
  }

  if (state === "present" && subnet === undefined && ip === undefined) {
    return { ok: false, codigo: "parametro_invalido_lab_fortios_address" };
  }

  const value: F2FortiosAddressParams = { name: nameRaw, state };
  if (type !== undefined) value.type = type;
  if (subnet !== undefined) value.subnet = subnet;
  if (ip !== undefined) value.ip = ip;
  return { ok: true, value };
}

/**
 * True se o endereço (ip ou parte host de subnet CIDR) está em faixa de
 * documentação RFC5737 — preferido para lab SC-FTG-W.
 */
export function ehEnderecoDocumentacaoLabF2Fortios(
  addressValue: string,
): boolean {
  const host = addressValue.includes("/")
    ? addressValue.split("/")[0]!
    : addressValue;
  if (!ipLiteralOk(host)) return false;
  return F2_FORTIOS_LAB_DOC_PREFIXES.some((p) => host.startsWith(p));
}

export function validateF2FortiosAddressPlanParameters(
  parameters: unknown,
): F2FortiosAddressValidateResult {
  return validateF2FortiosAddressParams(parameters);
}

/**
 * Valores explícitos que significam VDOM N/A no lab Address Object (appliance
 * sem VDOM confirmado). Qualquer outro valor → fail-closed.
 */
export const F2_FORTIOS_VDOM_NA_VALUES = [
  "N/A",
  "n/a",
  "NA",
  "na",
  "null",
  "none",
] as const;

export type F2FortiosVdomNaAssertOk = { ok: true; vdom: "N/A" };
export type F2FortiosVdomNaAssertFail = {
  ok: false;
  codigo: "f2_fortios_vdom_nao_aplicavel_obrigatorio";
};
export type F2FortiosVdomNaAssertResult =
  | F2FortiosVdomNaAssertOk
  | F2FortiosVdomNaAssertFail;

/**
 * Assert explícito: VDOM deve ser N/A (ausente, null ou literal N/A).
 * Recusa `root` / nomes de VDOM — operação address_object lab não escopa VDOM.
 */
export function assertVdomNaF2Fortios(
  vdom: unknown,
): F2FortiosVdomNaAssertResult {
  if (vdom === undefined || vdom === null || vdom === "") {
    return { ok: true, vdom: "N/A" };
  }
  if (typeof vdom !== "string") {
    return { ok: false, codigo: "f2_fortios_vdom_nao_aplicavel_obrigatorio" };
  }
  const trimmed = vdom.trim();
  if (
    (F2_FORTIOS_VDOM_NA_VALUES as readonly string[]).includes(trimmed)
  ) {
    return { ok: true, vdom: "N/A" };
  }
  return { ok: false, codigo: "f2_fortios_vdom_nao_aplicavel_obrigatorio" };
}
