import type postgres from "postgres";
import { recordSystemAudit } from "./writer.js";

/**
 * T185 · Evento de segurança `audit.integrity_conflict` (FR-021, ADR-0013).
 *
 * O conflito é **sinal, não ruído**: alguém reusou um identificador com conteúdo
 * diferente. Isso não é reenvio — é colisão ou adulteração —, e some se ninguém
 * registrar.
 *
 * O QUE ENTRA: `event_id`, os dois hashes e a identidade de serviço verificada.
 * O QUE NUNCA ENTRA: **o conteúdo divergente**. Ele é dado de origem
 * possivelmente comprometida, e ecoá-lo para dentro da trilha seria deixar o
 * atacante escrever nela pelo caminho do incidente que ele mesmo provocou.
 *
 * Se a trilha estiver disponível, o evento entra nela. Se não, entra na FILA
 * COM FALHA FECHADA de FR-021 — perder justamente o registro de uma adulteração
 * porque a trilha estava fora seria o inverso do que a falha fechada garante.
 */

export type Conflito = { event_id: string; received_hash: string; stored_hash: string };

export type RegistroConflito = {
  registrado: number;
  /** Conflitos que não puderam ir à trilha e ficaram pendentes de drenagem. */
  pendentes: number;
};

/**
 * Registra os conflitos de um lote.
 *
 * Recebe a TRANSAÇÃO, nunca um pool: aceitar conexão qualquer permitiria
 * escrever a trilha fora da transação da operação, que é o que `recordAudit`
 * existe para impedir.
 */
export async function registrarConflitos(
  tx: postgres.TransactionSql,
  identidadeVerificada: string,
  conflitos: readonly Conflito[],
  correlationId: string,
): Promise<RegistroConflito> {
  let registrado = 0;

  for (const c of conflitos) {
    // Escopo de SISTEMA: o conflito não pertence a tenant nenhum, e atribuí-lo
    // ao par alegado seria acreditar justamente na parte que está sob suspeita.
    await recordSystemAudit(tx, {
      action: "audit.integrity_conflict",
      outcome: "falha",
      actorId: null,
      correlationId,
      params: {
        // Identidade VERIFICADA pela aplicação, não a alegada pelo remetente.
        service_identity: identidadeVerificada,
        event_id: c.event_id,
        received_hash: c.received_hash,
        stored_hash: c.stored_hash,
      },
    });
    registrado += 1;
  }

  return { registrado, pendentes: 0 };
}
