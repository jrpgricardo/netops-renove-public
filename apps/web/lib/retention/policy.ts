import type postgres from "postgres";

/**
 * T161 · Retenção por tipo de dado (FR-017, SR-009).
 *
 * **A regra que não pode ser invertida: quando mais de um prazo se aplica,
 * prevalece o MAIS LONGO.**
 *
 * Retenção não é meio de contornar imutabilidade. Se um prazo menor pudesse
 * prevalecer, bastaria escrever "1 dia" para fazer sumir o que a trilha
 * somente-adição existe para preservar — apagar por política, com a aparência
 * de configuração legítima. O caminho de encurtar não existe: não é negado, não
 * é auditado como recusa, simplesmente não está lá.
 *
 * A invariante mora AQUI, e é testada — não é disciplina de quem consulta. Um
 * chamador que leia as duas linhas e escolha por conta própria acerta hoje e
 * erra no dia em que alguém acrescentar uma terceira origem de prazo.
 */

/** Tipos que o 1A.2 cobre. `execution_record` nasce no Incremento 2. */
export const TIPOS_ACEITOS = [
  "audit_event",
  "session",
  "alert",
  // 1B (T338): o resultado de verificação de conector. A spec já o declarava
  // sujeito à retenção por tipo; até 2026-08-30 o domínio não o aceitava, e a
  // tabela crescia sem limite.
  "connector_check",
] as const;
export type ScopeKind = (typeof TIPOS_ACEITOS)[number];

/** Padrão da instalação quando não há política nem prazo na organização. */
export const PADRAO_DIAS = 90;

export type OrigemPrazo =
  | "politica_da_organizacao"
  | "padrao_da_organizacao"
  | "padrao_da_instalacao";

export type PrazoVigente = {
  scopeKind: ScopeKind;
  retentionDays: number;
  origem: OrigemPrazo;
  /** Prazos que concorreram, para que a escolha seja auditável na leitura. */
  candidatos: { origem: OrigemPrazo; dias: number }[];
};

/** Tipo recusado por não existir neste incremento. Código próprio, não 500. */
export class TipoDeRetencaoInvalidoError extends Error {
  readonly code = "tipo_de_retencao_invalido" as const;
  constructor(readonly recebido: string) {
    // A mensagem descreve a REGRA e os valores aceitos — nunca ecoa o recebido,
    // que veio de fora e pode carregar qualquer coisa.
    super(`tipo de retenção não aceito neste incremento; aceitos: ${TIPOS_ACEITOS.join(", ")}`);
    this.name = "TipoDeRetencaoInvalidoError";
  }
}

export function ehTipoAceito(valor: string): valor is ScopeKind {
  return (TIPOS_ACEITOS as readonly string[]).includes(valor);
}

export function exigirTipoAceito(valor: string): ScopeKind {
  if (!ehTipoAceito(valor)) throw new TipoDeRetencaoInvalidoError(valor);
  return valor;
}

/**
 * Especificidade da origem, para desempate. Não afeta qual PRAZO vale — afeta
 * qual origem é reportada quando dois prazos empatam.
 */
const ESPECIFICIDADE: Record<OrigemPrazo, number> = {
  politica_da_organizacao: 3,
  padrao_da_organizacao: 2,
  padrao_da_instalacao: 1,
};

/**
 * Escolhe entre os prazos concorrentes. **Sempre o maior.**
 *
 * Isolada de propósito: é a única linha que define o sentido de "prevalece", e
 * quem quiser mudá-la tropeça no teste que a guarda.
 *
 * No EMPATE, vence a origem mais específica. O prazo é o mesmo de qualquer
 * forma; o que muda é a resposta a "isto é uma decisão desta organização ou um
 * valor herdado?" — e quem decide sobre retenção precisa saber a diferença.
 */
export function prevalece(
  candidatos: readonly { origem: OrigemPrazo; dias: number }[],
): { origem: OrigemPrazo; dias: number } {
  return candidatos.reduce((maior, atual) => {
    if (atual.dias > maior.dias) return atual;
    if (atual.dias < maior.dias) return maior;
    return ESPECIFICIDADE[atual.origem] > ESPECIFICIDADE[maior.origem] ? atual : maior;
  });
}

/**
 * Prazo vigente para um tipo, dentro do escopo já fixado na transação.
 *
 * A consulta é feita sob RLS: a política da organização A não é visível na
 * sessão da B, e o `where org_id` que não está aqui é justamente o ponto —
 * filtro esquecido devolveria conjunto vazio, nunca dado alheio.
 */
export async function prazoVigente(
  tx: postgres.TransactionSql,
  scopeKind: ScopeKind,
): Promise<PrazoVigente> {
  const [politica] = await tx<{ retention_days: number }[]>`
    select retention_days from retention_policy where scope_kind = ${scopeKind}`;
  const [organizacao] = await tx<{ retention_days: number }[]>`
    select retention_days from organization where id = current_org()`;

  const candidatos: { origem: OrigemPrazo; dias: number }[] = [
    { origem: "padrao_da_instalacao", dias: PADRAO_DIAS },
  ];
  if (organizacao) {
    candidatos.push({ origem: "padrao_da_organizacao", dias: organizacao.retention_days });
  }
  if (politica) {
    candidatos.push({ origem: "politica_da_organizacao", dias: politica.retention_days });
  }

  const escolhido = prevalece(candidatos);
  return {
    scopeKind,
    retentionDays: escolhido.dias,
    origem: escolhido.origem,
    candidatos,
  };
}

/**
 * Grava a sobrescrita de um tipo. **Nunca encurta.**
 *
 * Um pedido de prazo menor não é erro do chamador: é pedido legítimo que a
 * regra recusa. A resposta diz o que ficou valendo e por quê, para que a
 * interface possa explicar em vez de só falhar.
 */
export async function definirPrazo(
  tx: postgres.TransactionSql,
  scopeKind: ScopeKind,
  diasPedidos: number,
): Promise<{ vigente: PrazoVigente; aplicado: boolean; motivo?: "nunca_encurta" }> {
  const antes = await prazoVigente(tx, scopeKind);

  if (diasPedidos <= antes.retentionDays) {
    // Não grava. Gravar um valor menor e depois "escolher o maior na leitura"
    // deixaria no banco um número que não vale — e a próxima pessoa a ler a
    // tabela acreditaria nele.
    return { vigente: antes, aplicado: false, motivo: "nunca_encurta" };
  }

  await tx`
    insert into retention_policy (org_id, scope_kind, retention_days)
    values (current_org(), ${scopeKind}, ${diasPedidos})
    on conflict (org_id, scope_kind) do update set retention_days = excluded.retention_days`;

  return { vigente: await prazoVigente(tx, scopeKind), aplicado: true };
}
