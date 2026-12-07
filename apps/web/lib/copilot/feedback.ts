import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";

export type RatingFeedback = "util" | "nao_util";

/**
 * T634 · Persiste thumbs/correção. Só mensagens assistente da conversa do ator.
 */
export async function registrarFeedbackCopiloto(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: {
    conversationId: string;
    messageId: string;
    rating: RatingFeedback;
    note?: string | null;
  },
): Promise<{ id: string }> {
  const [msg] = await tx<{ id: string; role: string; conversation_id: string }[]>`
    select m.id, m.role, m.conversation_id
      from copilot_message m
      join copilot_conversation c on c.id = m.conversation_id
     where m.id = ${entrada.messageId}
       and m.conversation_id = ${entrada.conversationId}
       and c.user_id = ${atorId}
       and c.archived_at is null`;
  if (!msg || msg.role !== "assistant") {
    throw new Error("mensagem_invalida");
  }
  const note =
    typeof entrada.note === "string" && entrada.note.trim()
      ? entrada.note.trim().slice(0, 1000)
      : null;
  const [linha] = await tx<{ id: string }[]>`
    insert into copilot_feedback (
      org_id, environment_id, conversation_id, message_id, user_id, rating, note
    ) values (
      ${escopo.orgId}, ${escopo.environmentId},
      ${entrada.conversationId}, ${entrada.messageId}, ${atorId},
      ${entrada.rating}, ${note}
    )
    on conflict (message_id, user_id) do update set
      rating = excluded.rating,
      note = excluded.note,
      created_at = now()
    returning id`;
  await recordAudit(tx, escopo, {
    action: "copilot.feedback",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "copilot_message",
    targetId: entrada.messageId,
    params: {
      conversation_id: entrada.conversationId,
      message_id: entrada.messageId,
      rating: entrada.rating,
      has_note: Boolean(note),
    },
    correlationId,
  });
  return { id: linha!.id };
}
