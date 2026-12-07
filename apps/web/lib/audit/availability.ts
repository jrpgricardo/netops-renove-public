import type postgres from "postgres";

/**
 * T150 · Falha fechada ESTENDIDA (FR-021, SR-006).
 *
 * O 1A.1 garante que auditoria e operação vivem ou morrem juntas porque
 * compartilham transação: se a trilha não grava, a operação reverte. A garantia
 * é sólida — e só alcança quem está na mesma transação.
 *
 * A US2 traz operações que **não** compartilham transação com a trilha: a
 * ingestão de eventos do worker, a emissão de alerta, a drenagem. Para elas, a
 * atomicidade não existe, e SR-006 continua valendo: **não pode haver janela em
 * que uma operação crítica tenha sucesso sem registro possível**.
 *
 * O mecanismo aqui é o mais simples que cumpre isso: **perguntar antes**. Se a
 * trilha não consegue persistir agora, a operação crítica não começa. Não é
 * garantia atômica — é recusa preventiva, e a diferença precisa estar dita:
 * entre a verificação e a operação existe uma janela de milissegundos em que a
 * trilha pode cair. O que isso cobre é a indisponibilidade que dura, que é a
 * que acontece; o que não cobre é a falha que começa exatamente ali.
 *
 * Por isso a verificação NÃO substitui a transação compartilhada onde ela é
 * possível: `auditedOperation` continua sendo o caminho para tudo que pode ser
 * transacional.
 */

export class TrilhaIndisponivelError extends Error {
  readonly code = "trilha_indisponivel" as const;
  constructor(detalhe = "a trilha não pode persistir agora") {
    super(
      `operação crítica recusada: ${detalhe}. Nada acontece sem registro possível (SR-006) — ` +
        "não existe interruptor para desligar esta recusa",
    );
    this.name = "TrilhaIndisponivelError";
  }
}

/**
 * Confirma que a trilha aceita escrita, com uma sondagem em transação REVERTIDA.
 *
 * Conectividade não basta: um banco em somente-leitura, com disco cheio ou com
 * a permissão revogada responde ao `select 1` e recusa o `insert`. A sondagem
 * escreve de verdade e desfaz — é o que o 1A.1 já faz em `lib/health/probe.ts`,
 * e aqui a mesma ideia guarda a operação crítica.
 */
export async function trilhaPodePersistir(pool: postgres.Sql): Promise<boolean> {
  try {
    await pool.begin(async (tx) => {
      await tx`
        insert into audit_log (action, outcome, params_masked, correlation_id, retention_until)
        values ('health.probe', 'sucesso', '{}'::jsonb, ${`probe-${Date.now()}`},
                now() + interval '1 day')`;
      // Reverte SEMPRE: a sondagem não deixa rastro na trilha, senão a
      // verificação de saúde poluiria o que ela protege.
      throw new SondagemRevertida();
    });
    return false;
  } catch (e) {
    if (e instanceof SondagemRevertida) return true;
    return false;
  }
}

/** Sinal interno para reverter a sondagem. Nunca escapa deste módulo. */
class SondagemRevertida extends Error {}

/**
 * Executa uma operação crítica **somente se** a trilha puder registrar.
 *
 * Use quando a operação NÃO puder compartilhar transação com a trilha. Quando
 * puder, use `auditedOperation`: a garantia atômica é mais forte que esta.
 */
export async function comFalhaFechada<T>(
  pool: postgres.Sql,
  operacao: () => Promise<T>,
): Promise<T> {
  if (!(await trilhaPodePersistir(pool))) throw new TrilhaIndisponivelError();
  return operacao();
}
