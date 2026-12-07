import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { diagnosticarDispositivoLocal } from "@/lib/devices/diagnostico-guiado.js";
import { buscarDispositivo } from "@/lib/devices/registry.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const dispositivo = await buscarDispositivo(tx, id);
    if (!dispositivo) {
      return NextResponse.json({ erro: "dispositivo_nao_encontrado" }, { status: 404, headers: semCache });
    }
    const achados = await diagnosticarDispositivoLocal(tx, id);
    return NextResponse.json({ achados }, { headers: semCache });
  });
}
