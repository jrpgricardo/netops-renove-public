import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { listarExecucoesSync } from "@/lib/sync/types.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "sync.read");
    if (negado) return negado;

    const params = new URL(request.url).searchParams;
    const connectorId = params.get("connector_id") ?? undefined;
    if (connectorId && !UUID.test(connectorId)) {
      throw new DomainError(422, "conector_invalido");
    }

    const limite = params.has("limit") ? Number(params.get("limit")) : undefined;
    const offset = params.has("offset") ? Number(params.get("offset")) : undefined;
    if (
      (limite !== undefined && (!Number.isInteger(limite) || limite < 1)) ||
      (offset !== undefined && (!Number.isInteger(offset) || offset < 0))
    ) {
      throw new DomainError(422, "paginacao_invalida");
    }

    const listagem = await listarExecucoesSync(tx, {
      ...(connectorId ? { connectorId } : {}),
      ...(limite !== undefined ? { limite } : {}),
      ...(offset !== undefined ? { offset } : {}),
    });
    return NextResponse.json(
      {
        items: listagem.items.map((e) => ({
          ...e,
          startedAt: e.startedAt.toISOString(),
          finishedAt: e.finishedAt?.toISOString() ?? null,
        })),
        total: listagem.total,
        limit: listagem.limit,
        offset: listagem.offset,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
