import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";

/**
 * T623/FR-012 · `GET /api/copilot/conversations` — lista do usuário no escopo ativo.
 *
 * `withRequestContext`, e não `withRequestIdentity`: esta rota não fala com o
 * gateway LLM, então a transação única cobre a autorização e a leitura sem
 * segurar o pool por tempo relevante.
 *
 * Metadados SANITIZADOS (contrato): título, datas, arquivamento — nunca o
 * conteúdo das mensagens. A RLS já recorta pelo par org+ambiente; o filtro
 * por `user_id` aqui é ADICIONAL, porque a conversa é do USUÁRIO, não da
 * organização inteira — um Gestor não lê o que um Engenheiro perguntou ao
 * Copiloto só porque estão na mesma organização.
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "copilot.conversation.read");
    if (negado) return negado;

    const linhas = await tx<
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
       where user_id = ${ctx.userId}
       order by updated_at desc
       limit 100`;

    return NextResponse.json(
      {
        conversations: linhas.map((l) => ({
          id: l.id,
          title: l.title,
          created_at: l.created_at,
          updated_at: l.updated_at,
          archived_at: l.archived_at,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
