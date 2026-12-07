import type postgres from "postgres";

/**
 * T209 · Lease de trabalho agendado (B-015, ADR-0015).
 *
 * O trabalho é tomado com `SELECT ... FOR UPDATE SKIP LOCKED` e marcado com
 * `locked_until` e `locked_by`. Enquanto corre, o lease é **renovado**; ao
 * terminar, é liberado com o próximo `next_run_at`.
 *
 * **`SKIP LOCKED`, e não `NOWAIT`.** A segunda instância deve seguir para o
 * próximo trabalho, não falhar. Falhar transformaria concorrência normal — que
 * é o estado esperado numa instalação com mais de uma instância — em erro
 * registrado, e o log ensinaria a ignorar erros.
 *
 * **O lease vence; ele não morre com a conexão.** É essa diferença que faz a
 * queda de processo se resolver sozinha: passado o vencimento, outra instância
 * assume, sem intervenção manual. Um advisory lock daria exclusão mútua sem
 * deixar história — e história é o que se procura quando a drenagem atrasa.
 */

/** Duração do lease. Precisa ser MAIOR que o intervalo do laço (ADR-0015). */
export const LEASE_MS = Number(process.env.SCHEDULER_LEASE_MS ?? 120_000);

/** Categorias fechadas de falha. Nunca a mensagem crua. */
export type TipoDeFalha = "banco" | "cofre" | "rede" | "interno";

/** Falhas consecutivas antes de alertar. Uma é transitório; três são sintoma. */
export const FALHAS_PARA_ALERTAR = 3;

export type Trabalho = {
  nome: string;
  /** Quem tomou. Existe para diagnóstico: "travado" sem isso não diz onde olhar. */
  tomadoPor: string;
  consecutiveFailures: number;
};

/**
 * Tenta tomar um trabalho elegível. Devolve `null` quando não há — porque não
 * chegou a hora, ou porque outra instância já o tomou.
 *
 * A condição de elegibilidade cobre os dois casos em que o trabalho está livre:
 * lease nulo (nunca tomado ou já liberado) e lease **vencido** (a instância que
 * o tomou morreu). Sem o segundo, um processo morto travaria a fila para sempre.
 */
export async function tomarTrabalho(
  tx: postgres.TransactionSql,
  nome: string,
  instancia: string,
  agora: Date = new Date(),
): Promise<Trabalho | null> {
  const [linha] = await tx<{ name: string; consecutive_failures: number }[]>`
    select name, consecutive_failures
      from scheduled_job
     where name = ${nome}
       and next_run_at <= ${agora}
       and (locked_until is null or locked_until <= ${agora})
     for update skip locked`;

  if (!linha) return null;

  await tx`
    update scheduled_job
       set locked_until = ${new Date(agora.getTime() + LEASE_MS)},
           locked_by    = ${instancia},
           updated_at   = ${agora}
     where name = ${nome}`;

  return {
    nome: linha.name,
    tomadoPor: instancia,
    consecutiveFailures: linha.consecutive_failures,
  };
}

/**
 * Estende o lease de um trabalho em andamento.
 *
 * Trabalho longo não pode perder o lease e ver outra instância assumir enquanto
 * ainda corre — seria exatamente a duplicação que o mecanismo existe para
 * impedir. A renovação só vale se a instância AINDA é a dona: se o lease já
 * venceu e outra assumiu, esta precisa descobrir e parar.
 */
export async function renovarLease(
  tx: postgres.TransactionSql,
  nome: string,
  instancia: string,
  agora: Date = new Date(),
): Promise<boolean> {
  const linhas = await tx<{ name: string }[]>`
    update scheduled_job
       set locked_until = ${new Date(agora.getTime() + LEASE_MS)},
           updated_at   = ${agora}
     where name = ${nome}
       and locked_by = ${instancia}
       and locked_until > ${agora}
    returning name`;
  return linhas.length === 1;
}

/**
 * Libera o lease após sucesso, agendando a próxima execução.
 *
 * `consecutive_failures` volta a zero: o contador mede falhas SEGUIDAS, e uma
 * execução boa quebra a sequência. Sem isso, um alerta antigo continuaria a ser
 * disparado por falhas que já foram superadas.
 */
export async function concluirComSucesso(
  tx: postgres.TransactionSql,
  nome: string,
  instancia: string,
  proximaEm: Date,
  agora: Date = new Date(),
): Promise<void> {
  await tx`
    update scheduled_job
       set locked_until = null,
           locked_by    = null,
           next_run_at  = ${proximaEm},
           last_ok_at   = ${agora},
           last_error_kind = null,
           consecutive_failures = 0,
           updated_at   = ${agora}
     where name = ${nome} and locked_by = ${instancia}`;
}

/**
 * Libera o lease após falha e devolve quantas falhas seguidas já houve.
 *
 * O trabalho é reagendado normalmente: falhar não o tira da fila. O que muda é
 * o contador — e quando ele chega ao limite, quem chama emite o alerta. A
 * decisão de alertar fica FORA daqui de propósito: este módulo coordena
 * execução, e emitir alerta é outra responsabilidade.
 */
export async function concluirComFalha(
  tx: postgres.TransactionSql,
  nome: string,
  instancia: string,
  tipo: TipoDeFalha,
  proximaEm: Date,
  agora: Date = new Date(),
): Promise<number> {
  const [linha] = await tx<{ consecutive_failures: number }[]>`
    update scheduled_job
       set locked_until = null,
           locked_by    = null,
           next_run_at  = ${proximaEm},
           last_error_kind = ${tipo},
           consecutive_failures = consecutive_failures + 1,
           updated_at   = ${agora}
     where name = ${nome} and locked_by = ${instancia}
    returning consecutive_failures`;

  return linha?.consecutive_failures ?? 0;
}

/** `true` quando a contagem acabou de cruzar o limite — e só então. */
export function deveAlertar(falhasConsecutivas: number): boolean {
  // `===` e não `>=`: alertar a cada falha depois da terceira produziria um
  // alerta por ciclo enquanto o problema durasse. A desduplicação de `alert`
  // absorveria, mas o caminho mais honesto é não gerar.
  return falhasConsecutivas === FALHAS_PARA_ALERTAR;
}
