/**
 * Helpers SC-FTG-W — cleanup / tags residuais (simulação / unit).
 * Delega ao avaliador cross-vendor B-045c; mantém aliases Forti estáveis.
 */

import {
  avaliarWriteCleanupSnapshot,
  F2_FORTIOS_CLEANUP_TAG_PREFIXES,
  writeCleanupCompleto,
  WRITE_CLEANUP_CODES,
  type WriteCleanupCode,
  type WriteCleanupResult,
  type WriteCleanupSnapshot,
} from "./write-cleanup-snapshot.js";

export { F2_FORTIOS_CLEANUP_TAG_PREFIXES };

/** @deprecated Preferir WriteCleanupSnapshot — alias Forti estável. */
export type F2FortiosCleanupSnapshot = WriteCleanupSnapshot;

export const F2_FORTIOS_CLEANUP_CODES = WRITE_CLEANUP_CODES;

export type F2FortiosCleanupCode = WriteCleanupCode;

export type F2FortiosCleanupResult = WriteCleanupResult;

/**
 * Avalia snapshot de cleanup Forti. Qualquer residual → fail-closed (ok=false).
 * Interrupt sem zeragem produz código distinto para evidência.
 */
export function avaliarCleanupF2Fortios(
  snap: F2FortiosCleanupSnapshot,
): F2FortiosCleanupResult {
  return avaliarWriteCleanupSnapshot(snap);
}

/**
 * True somente se cleanup completo (tags 0, sessão 0, WRITE unbound).
 * Uso em gates de evidência / trap pós-sessão (unit).
 */
export function cleanupF2FortiosCompleto(
  snap: F2FortiosCleanupSnapshot,
): boolean {
  return writeCleanupCompleto(snap);
}
