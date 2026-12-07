import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { obterVisaoDescoberta } from "@/lib/devices/discovery.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, _request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;

    const visao = await obterVisaoDescoberta(tx, id);
    if (!visao) throw new DomainError(404, "nao_encontrado");

    return NextResponse.json(
      {
        ...visao,
        discovery: visao.discovery
          ? {
              ...visao.discovery,
              collectedAt: visao.discovery.collectedAt.toISOString(),
            }
          : null,
      },
      { headers: semCache },
    );
  });
}
