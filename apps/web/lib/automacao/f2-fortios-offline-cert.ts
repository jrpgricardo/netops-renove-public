/**
 * Certificação offline do ciclo F2 Forti Address Object.
 * Puro: consome classificações e snapshots já coletados no simulador.
 * Não abre sessão, binding, allowlist nem I/O na appliance.
 *
 * F2_PASS exige create convergente, pós-check presente, rollback cuja
 * pós-condição RO está ausente, e cleanup zerado. HTTP de delete com erro
 * não autoriza PASS nem o impede quando o GET final é 404.
 */

import type { F2FortiosCleanupResult } from "./f2-fortios-cleanup-precheck.js";
import type {
  F2FortiosAddressConvergenceResult,
  F2FortiosAddressMutateOutcome,
} from "./f2-fortios-address-convergence.js";

export const F2_FORTIOS_OFFLINE_VERDICTS = ["F2_PASS", "F2_ABORTED"] as const;

export type F2FortiosOfflineVerdict = (typeof F2_FORTIOS_OFFLINE_VERDICTS)[number];

const PREFIXO_LAB = "netops-lab-";
const CORRELATION_RE = /^[A-Za-z0-9._-]{1,64}$/;

export type F2FortiosOfflineCertInput = {
  /** Só `simulador` certifica. Qualquer outro valor aborta. */
  fonte: string;
  objectName: string;
  correlationId: string;
  /** Sessão simulada já expirada ou revogada antes do fim do ciclo. */
  sessionExpired: boolean;
  create: F2FortiosAddressMutateOutcome;
  postCreate: F2FortiosAddressConvergenceResult;
  rollback: F2FortiosAddressMutateOutcome;
  postRollback: F2FortiosAddressConvergenceResult;
  cleanup: F2FortiosCleanupResult;
};

export type F2FortiosOfflineCertResult = {
  verdict: F2FortiosOfflineVerdict;
  codigo: string;
  motivos: readonly string[];
};

function abortar(codigo: string, motivos: readonly string[]): F2FortiosOfflineCertResult {
  return { verdict: "F2_ABORTED", codigo, motivos };
}

/**
 * Certifica um ciclo já observado. Fail-closed em qualquer invariante quebrada.
 * A pós-condição RO do rollback prevalece sobre o HTTP do DELETE.
 */
export function certificarCicloOfflineF2Fortios(
  input: F2FortiosOfflineCertInput,
): F2FortiosOfflineCertResult {
  if (input.fonte !== "simulador") {
    return abortar("fonte_nao_simulador", ["fonte"]);
  }

  const nome = input.objectName.trim();
  if (!nome.startsWith(PREFIXO_LAB) || nome.length <= PREFIXO_LAB.length) {
    return abortar("prefixo_lab_ausente", ["objectName"]);
  }

  const correlation = input.correlationId.trim();
  if (!CORRELATION_RE.test(correlation)) {
    return abortar("correlacao_invalida", ["correlationId"]);
  }

  if (input.sessionExpired) {
    return abortar("PRECHECK_SESSION_EXPIRED", ["sessionExpired"]);
  }

  if (
    !input.create.ok ||
    (input.create.kind !== "applied" && input.create.kind !== "idempotent")
  ) {
    return abortar("create_nao_convergiu", [input.create.kind]);
  }

  if (!input.postCreate.ok) {
    return abortar(input.postCreate.codigo, input.postCreate.motivos);
  }

  const rollbackHttpOk = input.rollback.ok;
  const rollbackRoOk = input.postRollback.ok;
  if (!rollbackRoOk) {
    return abortar(input.postRollback.codigo, input.postRollback.motivos);
  }

  if (!input.cleanup.ok) {
    return abortar(input.cleanup.codigo, input.cleanup.motivos);
  }

  const motivos: string[] = [];
  if (!rollbackHttpOk) {
    motivos.push("delete_http_erro_pos_condicao_ausente");
  }
  return { verdict: "F2_PASS", codigo: "ciclo_offline_certificado", motivos };
}
