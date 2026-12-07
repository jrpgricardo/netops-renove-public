import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";

/**
 * T624/FR-012 · `GET /api/copilot/conversations/{id}` — detalhe com histórico.
 *
 * Mensagens `assistant` incluem `envelope_json` (facts, inferences, sources,
 * recommendations) — é o que o contrato promete e o que a UI precisa para
 * distinguir fato de inferência sem reprocessar texto livre (Constitution
 * VII). Mensagens `user` trazem só o texto que o próprio usuário digitou.
 *
 * "Não é sua" e "não existe" respondem IGUAL (404 genérico): a RLS já
 * recortou pelo par org+ambiente, e o filtro por `user_id` abaixo é o motivo
 * de a conversa de outro usuário na MESMA organização também desaparecer —
 * a mensagem de erro não pode servir de oráculo sobre o que existe.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "copilot.conversation.read");
    if (negado) return negado;

    const [conversa] = await tx<
      {
        id: string;
        title: string | null;
        created_at: Date;
        updated_at: Date;
        archived_at: Date | null;
      }[]
    >`
      select id, title, created_at, updated_at, archived_at
        from copilot_conversation
       where id = ${id} and user_id = ${ctx.userId}`;

    if (!conversa) throw new DomainError(404, "conversa_nao_encontrada");

    const mensagens = await tx<
      {
        id: string;
        role: "user" | "assistant" | "system";
        content_markdown: string;
        envelope_json: unknown;
        correlation_id: string;
        created_at: Date;
      }[]
    >`
      select id, role, content_markdown, envelope_json, correlation_id, created_at
        from copilot_message
       where conversation_id = ${id}
       order by created_at asc
       limit 500`;

    return NextResponse.json(
      {
        id: conversa.id,
        title: conversa.title,
        created_at: conversa.created_at,
        updated_at: conversa.updated_at,
        archived_at: conversa.archived_at,
        messages: mensagens.map((m) => ({
          id: m.id,
          role: m.role,
          content_markdown: m.content_markdown,
          // Só a mensagem assistant carrega envelope (constraint do banco,
          // 0029: `copilot_message_envelope_somente_assistente`).
          envelope: m.role === "assistant" ? m.envelope_json : null,
          correlation_id: m.correlation_id,
          created_at: m.created_at,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
