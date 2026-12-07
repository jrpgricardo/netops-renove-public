/**
 * Classificação de sucesso do rollback HW CML IOS-XE VLAN (T1391).
 *
 * Espelha a semântica do playbook `rollback_cml_iosxe_vlan.yml`: o rc do
 * wrapper `ssh -tt` NÃO decide sozinho. Sucesso exige pós-condição factual
 * (VLAN ausente) e ausência de erro operacional de transporte/CLI.
 *
 * Saídas devem chegar já sanitizadas (sem senha/token/PEM).
 */

export type CmlIosxeVlanRollbackSignals = {
  /** Exit code do wrapper SSH da remoção (`no vlan`). */
  remocaoRc: number;
  /** stdout+stderr da remoção, lowercased/sanitizado. */
  remocaoOutput: string;
  /** Exit code do wrapper SSH do pós-check (`show vlan id`). */
  posCheckRc: number;
  /** stdout+stderr do pós-check, lowercased/sanitizado. */
  posCheckOutput: string;
};

export type CmlIosxeVlanRollbackOutcome =
  | { ok: true; reason: "vlan_ausente_pos_check" }
  | {
      ok: false;
      reason:
        | "erro_transporte_remocao"
        | "erro_cli_remocao"
        | "erro_transporte_pos_check"
        | "erro_cli_pos_check"
        | "pos_check_indisponivel"
        | "vlan_ainda_presente";
    };

const TRANSPORTE = [
  "permission denied",
  "connection refused",
  "connection timed out",
  "connection reset",
  "no route to host",
  "network is unreachable",
  "could not resolve hostname",
  "host key verification failed",
  "authentication failed",
  "sshpass: failed",
  "kex_exchange_identification",
] as const;

const CLI_ERRO = [
  "% invalid input",
  "incomplete command",
  "ambiguous command",
  "% error",
  "command rejected",
  "unknown command",
] as const;

const AUSENTE = "not found in current vlan database";

function contemAlgum(haystack: string, needles: readonly string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

function normalizar(s: string): string {
  return (s ?? "").toLowerCase();
}

/** Id de VLAN ainda no texto. Quatro dígitos em qualquer lugar, ou 1–999 mesmo colado a outra palavra. */
function textoMostraIdVlan(texto: string): boolean {
  if (/\d{4}/.test(texto)) return true;
  const curtos = texto.match(/\d{1,3}/g) ?? [];
  return curtos.some((raw) => {
    const n = Number(raw);
    return n >= 1 && n <= 999;
  });
}

/**
 * Avalia o resultado do rollback a partir de sinais já capturados.
 * Não trata rc≠0 como sucesso automático: exige ausência de erro operacional
 * e a string factual de VLAN ausente no pós-check.
 */
export function classifyCmlIosxeVlanRollbackOutcome(
  signals: CmlIosxeVlanRollbackSignals,
): CmlIosxeVlanRollbackOutcome {
  const remOut = normalizar(signals.remocaoOutput);
  const posOut = normalizar(signals.posCheckOutput);

  if (contemAlgum(remOut, TRANSPORTE) || signals.remocaoRc === 255) {
    return { ok: false, reason: "erro_transporte_remocao" };
  }
  if (contemAlgum(remOut, CLI_ERRO)) {
    return { ok: false, reason: "erro_cli_remocao" };
  }

  if (contemAlgum(posOut, TRANSPORTE) || signals.posCheckRc === 255) {
    return { ok: false, reason: "erro_transporte_pos_check" };
  }
  if (contemAlgum(posOut, CLI_ERRO)) {
    return { ok: false, reason: "erro_cli_pos_check" };
  }

  if (!posOut.trim()) {
    return { ok: false, reason: "pos_check_indisponivel" };
  }

  if (posOut.includes(AUSENTE)) {
    // A frase de ausência sozinha é a pós-condição. Tabela VLAN ainda no
    // mesmo stdout é ambígua e não pode fechar o rollback como ok.
    const semFrase = posOut.replace(
      /vlan id \d+ not found in current vlan database/g,
      "",
    );
    // O id dentro da frase some com o replace. O que sobra — outro id,
    // tabela com espaços irregulares ou status suspend — ainda é presença.
    const restoAindaMostraVlan =
      /\bactive\b/.test(semFrase)
      || /\bsuspend\b/.test(semFrase)
      || /status\s+ports/.test(semFrase)
      || /\bvlan\b/.test(semFrase)
      || textoMostraIdVlan(semFrase);
    if (restoAindaMostraVlan) {
      return { ok: false, reason: "vlan_ainda_presente" };
    }
    // rc≠0 do wrapper SSH (ex.: 2 com ssh -tt) é aceitável somente aqui,
    // depois de excluir transporte/CLI e com pós-condição factual.
    return { ok: true, reason: "vlan_ausente_pos_check" };
  }

  // Qualquer saída utilizável sem a marca de ausência ⇒ VLAN ainda presente
  // ou resposta CLI inesperada — ambos são falha fail-closed.
  if (/\bvlan\b/.test(posOut) || textoMostraIdVlan(posOut)) {
    return { ok: false, reason: "vlan_ainda_presente" };
  }

  return { ok: false, reason: "pos_check_indisponivel" };
}
