import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { arquivarConector } from "@/lib/connectors/registry.js";
import { sql } from "@/lib/db/client.js";

/**
 * T326 · Arquivar (FR-027).
 *
 * **Arquivar, não apagar.** O histórico de verificações continua apontando para
 * um registro que existe, e a tabela nem tem `DELETE` concedido ao papel da
 * aplicação (0021). Um conector removido levaria junto a prova de que ele esteve
 * fora — que é justamente o que alguém consulta depois do incidente.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "connector.archive");
    if (negado) return negado;

    const feito = await arquivarConector(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      id,
    );
    if (!feito) throw new DomainError(404, "conector_nao_encontrado");
    return NextResponse.json({ id, status: "arquivado" }, { headers: { "Cache-Control": "no-store" } });
  });
}
