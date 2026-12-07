import type postgres from "postgres";

/**
 * T183 e T184 · Deduplicação idempotente e recusa de conflito (FR-021, ADR-0013).
 *
 * Distingue **reenvio** de **conflito**, e a distinção é a razão deste arquivo
 * existir. Com o índice único sozinho, um `event_id` já visto com conteúdo
 * diferente seria rejeitado pelo banco, e a ingestão o reportaria como
 * duplicata: o worker leria "recebi, já tinha" e removeria da fila **um evento
 * que nunca foi gravado**. A trilha perderia o registro, e ninguém saberia — o
 * pior desfecho para uma trilha que existe para não perder nada.
 */

export type EventoEntrada = {
  event_id: string;
  payload_hash: string;
  payload_schema_version: number;
};

/**
 * Genérico em `E` para que o chamador recupere o evento COMPLETO em `novos` —
 * é ele que vai ser gravado, e um tipo estreitado aqui obrigaria a rebuscar o
 * original por id, reabrindo a chance de gravar o evento errado.
 */
export type Classificacao<E extends EventoEntrada = EventoEntrada> = {
  /** Eventos inéditos: precisam ser gravados. */
  novos: E[];
  /** Já constavam com o MESMO conteúdo: reconhecidos, não gravados de novo. */
  duplicados: E[];
  /** Mesmo id, conteúdo DIFERENTE: não é reenvio, é colisão ou adulteração. */
  conflitos: { event_id: string; received_hash: string; stored_hash: string }[];
};

/**
 * Classifica um lote contra o que já está na trilha.
 *
 * A consulta é feita de uma vez, e não evento a evento: um lote de 500 produziria
 * 500 idas ao banco no caminho quente da ingestão.
 */
export async function classificarLote<E extends EventoEntrada>(
  tx: postgres.TransactionSql,
  eventos: readonly E[],
): Promise<Classificacao<E>> {
  const resultado: Classificacao<E> = { novos: [], duplicados: [], conflitos: [] };
  if (eventos.length === 0) return resultado;

  const ids = eventos.map((e) => e.event_id);
  // Pela função de identidade (0019), e NÃO por `select ... from audit_log`.
  //
  // Evento de sistema tem `org_id` nulo, e a política de leitura da trilha é
  // restrita ao par corrente desde a 0015 — por decisão: gravar evento de
  // sistema é obrigação, lê-lo é ato de plataforma. Consultando a tabela
  // direto, a ingestão não enxergaria o próprio reenvio, tentaria gravar de
  // novo e morreria no índice único; o worker leria "erro" onde deveria ler
  // "já recebi", e reenviaria para sempre.
  //
  // A função devolve APENAS id, hash e versão. Um hash não conta o que
  // aconteceu — só permite dizer se o que chegou agora é igual ao que chegou
  // antes, que é exatamente a pergunta desta função.
  const existentes = await tx<
    { event_id: string; payload_hash: string; payload_schema_version: string }[]
  >`select event_id, payload_hash, payload_schema_version
      from audit_event_identity(${ids})`;

  const porId = new Map(existentes.map((l) => [l.event_id, l]));

  for (const evento of eventos) {
    const persistido = porId.get(evento.event_id);
    if (!persistido) {
      resultado.novos.push(evento);
      continue;
    }

    // Versões diferentes da forma canônica NÃO são comparáveis. Tratá-las como
    // divergentes produziria conflito falso em massa durante uma atualização,
    // justamente quando os dois lados rodam versões distintas por algum tempo.
    // A resposta é a mesma do reenvio idêntico: reconhecer, não gravar.
    if (Number(persistido.payload_schema_version) !== evento.payload_schema_version) {
      resultado.duplicados.push(evento);
      continue;
    }

    if (persistido.payload_hash === evento.payload_hash) {
      resultado.duplicados.push(evento);
      continue;
    }

    resultado.conflitos.push({
      event_id: evento.event_id,
      received_hash: evento.payload_hash,
      stored_hash: persistido.payload_hash,
    });
  }

  return resultado;
}

/**
 * `202` com `duplicates` — nunca `409` — para o reenvio idêntico.
 *
 * `409` é erro, e um cliente que recebe erro tende a tentar de novo: seria um
 * laço em que cada tentativa "falha" e cada falha gera nova tentativa. `202` com
 * contagem diz "recebi, já tinha", e o worker remove da fila com segurança.
 *
 * `accepted` + `duplicates` é sempre o tamanho do lote — é o que permite ao
 * worker conferir que nada ficou pelo caminho.
 */
export function respostaAceita(c: Classificacao): { accepted: number; duplicates: number } {
  return { accepted: c.novos.length, duplicates: c.duplicados.length };
}
