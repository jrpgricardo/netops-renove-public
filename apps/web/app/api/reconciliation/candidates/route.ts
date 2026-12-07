import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { listarCandidatos } from "@/lib/sync/types.js";

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "sync.read");
    if (negado) return negado;

    const url = new URL(request.url);
    const status = (url.searchParams.get("status") ?? "pending") as
      | "pending"
      | "confirmed"
      | "rejected";

    const candidatos = await listarCandidatos(tx, status);
    return NextResponse.json(
      {
        items: candidatos.map((c) => ({
          ...c,
          createdAt: c.createdAt.toISOString(),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
