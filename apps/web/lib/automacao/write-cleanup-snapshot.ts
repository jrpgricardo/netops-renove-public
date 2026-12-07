/**
 * B-045c — avaliador puro de snapshot de cleanup WRITE (cross-vendor).
 *
 * Fail-closed se residual ≠ 0 (sessão, WRITE bind, tags nft .82/.81, allowlist).
 * Interrupt sem zeragem → código distinto para evidência.
 * Não executa nft/iptables nem I/O em appliance — só avalia contagens declaradas.
 *
 * SC-134 / F2 CML / F2 Forti compartilham o shape; prefixos de tag são
 * inventário (trap operacional). Unificação de CRUD de sessão, bind WRITE
 * e playbooks AWX permanece fora deste módulo (DEFERRED_SCOPE).
 */

/** Tags SC-134 WRITE / callback / AWX API — esperadas em 0 pós-cleanup. */
export const SC134_CLEANUP_TAG_PREFIXES = [
  "netops-sc134-w",
  "netops-sc134-cbx",
  "netops-sc134-awx",
] as const;

/** Tags F2 CML IOS-XE WRITE — distintas de RO (`netops-cml-iosxe-r`) e SC-134. */
export const F2_CML_IOSXE_CLEANUP_TAG_PREFIXES = [
  "netops-cml-iosxe-w",
] as const;

/** Tags F2 Forti WRITE (egress / allowlist). */
export const F2_FORTIOS_CLEANUP_TAG_PREFIXES = [
  "netops-sc-ftg-w",
  "netops-ftg-w",
] as const;

export type WriteCleanupSnapshot = {
  /** Sessões WRITE ativas do trilho (deve ser 0). */
  sessionActiveCount: number;
  /** Devices com primary WRITE (deve ser 0 pós-restore RO). */
  writeDevicesBound: number;
  /** Contagem de tags nft/iptables no host .82 (deve ser 0). */
  nftTagCount82: number;
  /** Contagem de tags nft/iptables no host .81 (deve ser 0). */
  nftTagCount81: number;
  /** `DEVICE_INSTALLATION_ALLOWLIST` length (deve ser 0). */
  deviceInstallationAllowlistLen: number;
  /**
   * true se a sessão foi interrompida (SIGINT/trap) — ainda exige zeragem;
   * incompleto → CLEANUP_INCOMPLETE_AFTER_INTERRUPT.
   */
  interrupted: boolean;
};

export const WRITE_CLEANUP_CODES = [
  "CLEANUP_OK",
  "CLEANUP_INCOMPLETE",
  "CLEANUP_INCOMPLETE_AFTER_INTERRUPT",
] as const;

export type WriteCleanupCode = (typeof WRITE_CLEANUP_CODES)[number];

export type WriteCleanupResult = {
  ok: boolean;
  codigo: WriteCleanupCode;
  residual: {
    sessions: number;
    writeDevices: number;
    tags82: number;
    tags81: number;
    allowlistLen: number;
  };
  motivos: readonly string[];
};

function contagemNaoNegativa(n: number): number {
  if (!Number.isFinite(n) || n < 0) return Number.POSITIVE_INFINITY;
  return Math.trunc(n);
}

/**
 * Avalia snapshot de cleanup WRITE. Qualquer residual → fail-closed (ok=false).
 * Interrupt sem zeragem produz código distinto para evidência.
 */
export function avaliarWriteCleanupSnapshot(
  snap: WriteCleanupSnapshot,
): WriteCleanupResult {
  const sessions = contagemNaoNegativa(snap.sessionActiveCount);
  const writeDevices = contagemNaoNegativa(snap.writeDevicesBound);
  const tags82 = contagemNaoNegativa(snap.nftTagCount82);
  const tags81 = contagemNaoNegativa(snap.nftTagCount81);
  const allowlistLen = contagemNaoNegativa(
    snap.deviceInstallationAllowlistLen,
  );

  const residual = {
    sessions,
    writeDevices,
    tags82,
    tags81,
    allowlistLen,
  };

  const motivos: string[] = [];
  if (sessions !== 0) motivos.push("sessao_f2_ativa_residual");
  if (writeDevices !== 0) motivos.push("write_bind_residual");
  if (tags82 !== 0) motivos.push("nft_tags_82_residual");
  if (tags81 !== 0) motivos.push("nft_tags_81_residual");
  if (allowlistLen !== 0) motivos.push("device_allowlist_residual");

  if (motivos.length === 0) {
    return {
      ok: true,
      codigo: "CLEANUP_OK",
      residual: {
        sessions: 0,
        writeDevices: 0,
        tags82: 0,
        tags81: 0,
        allowlistLen: 0,
      },
      motivos: [],
    };
  }

  return {
    ok: false,
    codigo: snap.interrupted
      ? "CLEANUP_INCOMPLETE_AFTER_INTERRUPT"
      : "CLEANUP_INCOMPLETE",
    residual,
    motivos,
  };
}

/**
 * True somente se cleanup completo (tags 0, sessão 0, WRITE unbound).
 * Uso em gates de evidência / trap pós-sessão (unit).
 */
export function writeCleanupCompleto(snap: WriteCleanupSnapshot): boolean {
  return avaliarWriteCleanupSnapshot(snap).ok;
}
