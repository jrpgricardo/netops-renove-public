import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { buscarIncidente } from "@/lib/ops/incidentes.js";
import { correlacionarComIncidente } from "@/lib/ops/eventos.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "incident.read");
    if (negado) return negado;
    const incidente = await buscarIncidente(tx, id);
    if (!incidente) {
      return NextResponse.json({ erro: "incidente_nao_encontrado" }, { status: 404, headers: semCache });
    }
    const eventos = await correlacionarComIncidente(
      tx,
      id,
      incidente.deviceId,
      incidente.updatedAt,
    );
    return NextResponse.json({ eventos }, { headers: semCache });
  });
}
