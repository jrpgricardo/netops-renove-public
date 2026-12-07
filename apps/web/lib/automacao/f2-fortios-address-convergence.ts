/**
 * Avaliação fail-closed de convergência Address Object (SC-FTG-W).
 * Espelha asserts dos playbooks sim/HW — puro, sem I/O appliance/cofre.
 *
 * Fases:
 * - `post_create` → present + ownership no comment
 * - `post_rollback` → absent (HTTP 404 / sem results)
 */

export const F2_FORTIOS_ADDRESS_CONVERGENCE_CODES = [
  "pos_checagem_convergente_fortios_address",
  "pos_checagem_divergente_fortios_address_object",
  "rollback_nao_convergiu_fortios_address_object",
] as const;

export type F2FortiosAddressConvergenceCode =
  (typeof F2_FORTIOS_ADDRESS_CONVERGENCE_CODES)[number];

/** Códigos HTTP/detail do simulador address (cenários negativos). */
export const F2_FORTIOS_ADDRESS_SIM_DETAILS = [
  "address_ownership_conflict",
  "address_vinculado_a_policy",
  "ownership_marker_divergente",
  "ownership_marker_ausente_no_pedido",
  "address_sem_ownership_marker",
  "tls_hi_bloqueada",
  "sem_permissao_escrita_address",
  "falha_simulada_fortios",
  "timeout_simulado_fortios",
  "corpo_malformado",
  "delete_erro_pos_condicao_ausente",
] as const;

export type F2FortiosAddressSimDetail =
  (typeof F2_FORTIOS_ADDRESS_SIM_DETAILS)[number];

export type F2FortiosAddressSnapshot = {
  name?: string;
  comment?: string;
  subnet?: string;
};

export type F2FortiosAddressConvergenceInput = {
  phase: "post_create" | "post_rollback";
  /** Status HTTP do GET address (200 present / 404 absent). */
  httpStatus: number;
  /** Corpo `results` do simulador/API (vazio se 404). */
  results?: readonly F2FortiosAddressSnapshot[] | null;
  expectedName: string;
  /** Marcador completo `netops-f2:<correlation>`. */
  ownershipMarker: string;
};

export type F2FortiosAddressConvergenceResult =
  | { ok: true; codigo: "pos_checagem_convergente_fortios_address" }
  | {
      ok: false;
      codigo:
        | "pos_checagem_divergente_fortios_address_object"
        | "rollback_nao_convergiu_fortios_address_object";
      motivos: readonly string[];
    };

export type F2FortiosAddressMutateOutcome =
  | { ok: true; kind: "applied" | "idempotent" | "absent" | "deleted" }
  | {
      ok: false;
      kind:
        | "name_conflict"
        | "ownership_incorrect"
        | "policy_bound"
        | "tls_hi_blocked"
        | "auth_401"
        | "auth_403"
        | "timeout"
        | "server_error"
        | "malformed"
        | "unknown";
      detail?: string;
    };

type CorpoMutacaoAddress = {
  detail?: string;
  applied?: boolean;
  idempotent?: boolean;
  absent?: boolean;
  deleted?: boolean;
};

function corpoMutacaoAddress(body: unknown): CorpoMutacaoAddress | null {
  if (body == null || typeof body !== "object" || Array.isArray(body)) return null;
  const row = body as Record<string, unknown>;
  const corpo: CorpoMutacaoAddress = {};
  if (typeof row.detail === "string") corpo.detail = row.detail;
  if (typeof row.applied === "boolean") corpo.applied = row.applied;
  if (typeof row.idempotent === "boolean") corpo.idempotent = row.idempotent;
  if (typeof row.absent === "boolean") corpo.absent = row.absent;
  if (typeof row.deleted === "boolean") corpo.deleted = row.deleted;
  return corpo;
}

/**
 * Classifica resposta POST/DELETE do simulador address (puro, sem I/O).
 * Não autoriza mutação — só mapeia cenários fail-closed de laboratório.
 * HTTP 200 só é sucesso com flag explícita (`applied`, `idempotent`, `absent` ou `deleted`).
 */
export function classificarMutacaoAddressF2Fortios(input: {
  httpStatus: number;
  body?: unknown;
}): F2FortiosAddressMutateOutcome {
  const corpo = corpoMutacaoAddress(input.body);
  const detail = corpo?.detail;
  const fail = (
    kind: Extract<F2FortiosAddressMutateOutcome, { ok: false }>["kind"],
  ): F2FortiosAddressMutateOutcome =>
    detail !== undefined
      ? { ok: false, kind, detail }
      : { ok: false, kind };

  if (input.httpStatus === 401) {
    return fail("auth_401");
  }
  if (input.httpStatus === 403) {
    if (detail === "tls_hi_bloqueada") {
      return fail("tls_hi_blocked");
    }
    if (
      detail === "ownership_marker_divergente" ||
      detail === "ownership_marker_ausente_no_pedido" ||
      detail === "address_sem_ownership_marker"
    ) {
      return fail("ownership_incorrect");
    }
    return fail("auth_403");
  }
  if (input.httpStatus === 409) {
    if (detail === "address_vinculado_a_policy") {
      return fail("policy_bound");
    }
    if (detail === "address_ownership_conflict") {
      return fail("name_conflict");
    }
    return fail("unknown");
  }
  if (input.httpStatus === 504 || detail === "timeout_simulado_fortios") {
    return fail("timeout");
  }
  if (input.httpStatus >= 500) {
    return fail("server_error");
  }
  if (input.httpStatus === 200 && corpo == null) {
    return { ok: false, kind: "malformed", detail: "corpo_malformado" };
  }
  if (input.httpStatus === 200 && corpo) {
    // Flag de sucesso não cobre detail de erro no mesmo corpo.
    if (detail && (F2_FORTIOS_ADDRESS_SIM_DETAILS as readonly string[]).includes(detail)) {
      return fail(kindDoDetailDeErro(detail));
    }
    if (corpo.idempotent) return { ok: true, kind: "idempotent" };
    if (corpo.absent) return { ok: true, kind: "absent" };
    if (corpo.deleted) return { ok: true, kind: "deleted" };
    if (corpo.applied === true) return { ok: true, kind: "applied" };
  }
  return fail("unknown");
}

function kindDoDetailDeErro(
  detail: string,
): Extract<F2FortiosAddressMutateOutcome, { ok: false }>["kind"] {
  if (detail === "timeout_simulado_fortios") return "timeout";
  if (detail === "corpo_malformado") return "malformed";
  if (
    detail === "ownership_marker_divergente" ||
    detail === "ownership_marker_ausente_no_pedido" ||
    detail === "address_sem_ownership_marker"
  ) {
    return "ownership_incorrect";
  }
  if (detail === "address_ownership_conflict") return "name_conflict";
  if (detail === "address_vinculado_a_policy") return "policy_bound";
  if (detail === "tls_hi_bloqueada") return "tls_hi_blocked";
  if (detail === "sem_permissao_escrita_address") return "auth_403";
  return "unknown";
}

const CARACTERE_TOKEN = /[A-Za-z0-9._-]/;

/** Marcador inteiro, com fronteira de token. Prefixo (`ab.cd` dentro de `ab.cd-EXTRA`) não conta. */
function comentarioTemMarcadorExato(comment: string, marker: string): boolean {
  if (!marker) return false;
  let from = 0;
  while (from < comment.length) {
    const at = comment.indexOf(marker, from);
    if (at < 0) return false;
    const antes = at > 0 ? comment[at - 1]! : "";
    const depois = comment[at + marker.length] ?? "";
    const antesOk = antes === "" || !CARACTERE_TOKEN.test(antes);
    const depoisOk = depois === "" || !CARACTERE_TOKEN.test(depois);
    if (antesOk && depoisOk) return true;
    from = at + marker.length;
  }
  return false;
}

/**
 * Avalia snapshot GET já coletado. Nunca inventa objeto nem lê cofre.
 */
export function avaliarConvergenciaAddressF2Fortios(
  input: F2FortiosAddressConvergenceInput,
): F2FortiosAddressConvergenceResult {
  const marker = input.ownershipMarker.trim();
  const name = input.expectedName.trim();
  const results = input.results ?? [];

  if (input.phase === "post_create") {
    const motivos: string[] = [];
    if (input.httpStatus !== 200) {
      motivos.push("http_nao_present");
    }
    if (results.length !== 1) {
      motivos.push("results_count");
    } else {
      const row = results[0]!;
      if ((row.name ?? "").trim() !== name) {
        motivos.push("name_diverge");
      }
      const comment = row.comment ?? "";
      if (!comentarioTemMarcadorExato(comment, marker)) {
        motivos.push("ownership_ausente_ou_divergente");
      }
    }
    if (motivos.length > 0) {
      return {
        ok: false,
        codigo: "pos_checagem_divergente_fortios_address_object",
        motivos,
      };
    }
    return { ok: true, codigo: "pos_checagem_convergente_fortios_address" };
  }

  // post_rollback — ausente
  const motivosRb: string[] = [];
  if (input.httpStatus !== 404) {
    motivosRb.push("http_ainda_present");
  }
  if (results.length !== 0) {
    motivosRb.push("results_ainda_presentes");
  }
  if (motivosRb.length > 0) {
    return {
      ok: false,
      codigo: "rollback_nao_convergiu_fortios_address_object",
      motivos: motivosRb,
    };
  }
  return { ok: true, codigo: "pos_checagem_convergente_fortios_address" };
}
