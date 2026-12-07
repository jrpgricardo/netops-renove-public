import type { IdentidadeVerificada } from "./verify.js";

/**
 * T147 · Derivação de escopo a partir da identidade VERIFICADA (FR-020, SR-005).
 *
 * **O escopo vem da verificação, nunca da alegação.** Um evento que chega pela
 * ingestão carrega `claimed_org_id` e `claimed_environment_id`, e os dois são
 * informativos: só entram na trilha se coincidirem com o que foi verificado.
 *
 * Aceitar o alegado transformaria a trilha em superfície de injeção — um
 * atacante escolheria em qual organização plantar o registro, e o registro
 * pareceria legítimo para sempre, porque a trilha não permite apagar.
 *
 * Três desfechos, e o terceiro é o que a garantia existe para cobrir:
 *
 *   1. **não verificável** → escopo de sistema, dados mínimos;
 *   2. **verificado e coincidente** → escopo verificado;
 *   3. **divergente** → escopo de SISTEMA, com a divergência anotada.
 *
 * O terceiro caso jamais grava no escopo alegado. E a divergência é anotada
 * porque perdê-la em silêncio seria pior que recusar: alguém tentou plantar um
 * registro em outro par, e isso é sinal.
 */

export type EscopoVerificado = { orgId: string; environmentId: string };

export type Alegado = {
  claimedOrgId?: string | null;
  claimedEnvironmentId?: string | null;
};

export type OrigemEscopo = "verificado" | "sistema_nao_verificavel" | "sistema_divergencia";

export type EscopoDerivado = {
  /** `null` significa escopo de SISTEMA — nunca "escopo desconhecido". */
  orgId: string | null;
  environmentId: string | null;
  origem: OrigemEscopo;
  /** Presente só quando houve divergência. Vai para a trilha como parâmetro. */
  divergencia?: { claimedOrgId: string | null; claimedEnvironmentId: string | null };
};

export function derivarEscopo(
  identidade: IdentidadeVerificada,
  verificado: EscopoVerificado | null,
  alegado: Alegado,
): EscopoDerivado {
  const temAlegacao =
    (alegado.claimedOrgId ?? null) !== null || (alegado.claimedEnvironmentId ?? null) !== null;

  // 1. Sem escopo verificável, o evento vai para escopo de sistema — mesmo que
  //    o remetente alegue um par. A identidade de serviço atende todas as
  //    organizações; deduzir escopo dela seria inventar.
  if (verificado === null) {
    if (!temAlegacao) {
      return { orgId: null, environmentId: null, origem: "sistema_nao_verificavel" };
    }
    // Alegou sem que houvesse o que verificar: é divergência, e vira sinal.
    return {
      orgId: null,
      environmentId: null,
      origem: "sistema_divergencia",
      divergencia: {
        claimedOrgId: alegado.claimedOrgId ?? null,
        claimedEnvironmentId: alegado.claimedEnvironmentId ?? null,
      },
    };
  }

  // 2. Não alegou nada: o verificado prevalece, sem divergência a anotar.
  if (!temAlegacao) {
    return { orgId: verificado.orgId, environmentId: verificado.environmentId, origem: "verificado" };
  }

  const coincide =
    alegado.claimedOrgId === verificado.orgId &&
    alegado.claimedEnvironmentId === verificado.environmentId;

  if (coincide) {
    return { orgId: verificado.orgId, environmentId: verificado.environmentId, origem: "verificado" };
  }

  // 3. Divergiu. NÃO grava no alegado, e não grava no verificado: vai para
  //    sistema, com a divergência anotada. Gravar no verificado esconderia a
  //    tentativa; gravar no alegado seria exatamente a injeção que isto impede.
  void identidade;
  return {
    orgId: null,
    environmentId: null,
    origem: "sistema_divergencia",
    divergencia: {
      claimedOrgId: alegado.claimedOrgId ?? null,
      claimedEnvironmentId: alegado.claimedEnvironmentId ?? null,
    },
  };
}

/** `true` quando o evento precisa gerar registro de divergência (SR-005). */
export function houveDivergencia(e: EscopoDerivado): boolean {
  return e.origem === "sistema_divergencia";
}
