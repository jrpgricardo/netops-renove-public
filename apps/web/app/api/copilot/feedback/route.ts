import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { registrarFeedbackCopiloto } from "@/lib/copilot/feedback.js";

const semCache = { "Cache-Control": "no-store" } as const;
const RATINGS = new Set(["util", "nao_util"]);

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "copilot.feedback");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      conversation_id?: unknown;
      message_id?: unknown;
      rating?: unknown;
      note?: unknown;
    };
    if (typeof corpo.conversation_id !== "string" || !corpo.conversation_id) {
      throw new DomainError(400, "conversation_id_obrigatorio");
    }
    if (typeof corpo.message_id !== "string" || !corpo.message_id) {
      throw new DomainError(400, "message_id_obrigatorio");
    }
    if (typeof corpo.rating !== "string" || !RATINGS.has(corpo.rating)) {
      throw new DomainError(400, "rating_invalido");
    }
    try {
      const feedback = await registrarFeedbackCopiloto(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        {
          conversationId: corpo.conversation_id,
          messageId: corpo.message_id,
          rating: corpo.rating as "util" | "nao_util",
          note: typeof corpo.note === "string" ? corpo.note : null,
        },
      );
      return NextResponse.json({ feedback }, { status: 201, headers: semCache });
    } catch (err) {
      if (err instanceof Error && err.message === "mensagem_invalida") {
        throw new DomainError(404, "mensagem_invalida");
      }
      throw err;
    }
  });
}
