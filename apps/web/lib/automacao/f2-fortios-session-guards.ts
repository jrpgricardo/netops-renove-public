/**
 * Guards puros SC-FTG-W — sessão expirada / hash diverge / vault indisponível.
 * Sem leitura de cofre: só avalia flags e timestamps declarados (unit / pré-voo).
 */

import { DomainError } from "../api/session.js";

/** Códigos fail-closed alinhados a evidência / live-prerequisites. */
export const F2_FORTIOS_SESSION_GUARD_CODES = [
  "PRECHECK_SESSION_EXPIRED",
  "PRECHECK_PLAYBOOK_HASH_DIVERGE",
  "PRECHECK_RO_VAULT_UNAVAILABLE",
  "f2_fortios_sessao_expirada",
] as const;

export type F2FortiosSessionGuardCode =
  (typeof F2_FORTIOS_SESSION_GUARD_CODES)[number];

export type F2FortiosSessionTimeSlice = {
  status: "ativa" | "revogada";
  starts_at: Date;
  ends_at: Date;
};

export type F2FortiosSessionClass =
  | "ativa"
  | "expirada"
  | "revogada"
  | "ausente"
  | "ainda_nao_iniciada";

/**
 * Classifica sessão F2 Forti sem I/O — puro.
 * `carregarSessaoEscritaF2FortiosAtiva` filtra expiradas; este helper
 * distingue expirada vs ausente para códigos explícitos.
 */
export function classificarSessaoF2Fortios(
  sessao: F2FortiosSessionTimeSlice | null | undefined,
  agora: Date = new Date(),
): F2FortiosSessionClass {
  if (!sessao) return "ausente";
  if (sessao.status === "revogada") return "revogada";
  const t = agora.getTime();
  const inicio = sessao.starts_at.getTime();
  const fim = sessao.ends_at.getTime();
  if (!Number.isFinite(t) || !Number.isFinite(inicio) || !Number.isFinite(fim)) {
    return "expirada";
  }
  if (t < inicio) return "ainda_nao_iniciada";
  if (t >= fim) return "expirada";
  return "ativa";
}

/**
 * Fail-closed: sessão exigida e classificada como expirada → DomainError 409.
 * Ausente / revogada / ainda não iniciada → `f2_fortios_sessao_obrigatoria`
 * (mesmo contrato de assertSessaoEscritaF2Fortios quando o SELECT não devolve).
 */
export function assertSessaoF2FortiosNaoExpirada(
  sessao: F2FortiosSessionTimeSlice | null | undefined,
  agora: Date = new Date(),
): asserts sessao is F2FortiosSessionTimeSlice {
  const cls = classificarSessaoF2Fortios(sessao, agora);
  if (cls === "ativa") return;
  if (cls === "expirada") {
    throw new DomainError(409, "f2_fortios_sessao_expirada");
  }
  throw new DomainError(409, "f2_fortios_sessao_obrigatoria");
}

export type F2FortiosHashAlignmentInput = {
  diskHash: string;
  catalogHash: string;
  contentHashesDoc?: string | null;
  awxProjectHash?: string | null;
};

/**
 * Alinhamento de content_hash (64 hex). Divergência → fail-closed.
 * Não lê disco/AWX — só compara strings já obtidas pelo caller.
 */
export function avaliarAlinhamentoHashPlaybookF2Fortios(
  input: F2FortiosHashAlignmentInput,
):
  | { ok: true }
  | { ok: false; codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE"; motivos: string[] } {
  const motivos: string[] = [];
  const disk = input.diskHash.trim().toLowerCase();
  const catalog = input.catalogHash.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(disk) || !/^[0-9a-f]{64}$/.test(catalog)) {
    return {
      ok: false,
      codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      motivos: ["hash_formato_invalido"],
    };
  }
  if (disk !== catalog) motivos.push("disk_vs_catalog");
  if (input.contentHashesDoc != null && input.contentHashesDoc !== "") {
    const doc = input.contentHashesDoc.trim().toLowerCase();
    if (doc !== disk) motivos.push("disk_vs_content_hashes_md");
  }
  if (input.awxProjectHash != null && input.awxProjectHash !== "") {
    const awx = input.awxProjectHash.trim().toLowerCase();
    if (awx !== disk) motivos.push("disk_vs_awx");
  }
  if (motivos.length > 0) {
    return {
      ok: false,
      codigo: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
      motivos,
    };
  }
  return { ok: true };
}

/**
 * Cofre RO: só avalia flag operacional (HTTP 404/5xx → unavailable).
 * Nunca lê valor de segredo.
 */
export function avaliarVaultRoDisponivelF2Fortios(input: {
  vaultHttpReachable: boolean;
  /** true se metadata aponta versão e o cofre responde 200 sem expor valor. */
  vaultVersionReadable: boolean;
}):
  | { ok: true }
  | { ok: false; codigo: "PRECHECK_RO_VAULT_UNAVAILABLE" } {
  if (!input.vaultHttpReachable || !input.vaultVersionReadable) {
    return { ok: false, codigo: "PRECHECK_RO_VAULT_UNAVAILABLE" };
  }
  return { ok: true };
}
