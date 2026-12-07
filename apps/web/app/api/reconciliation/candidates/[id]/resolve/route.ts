import { NextResponse } from "next/server";
import { z } from "zod";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { resolverCandidato, PromocaoError } from "@/lib/sync/promote.js";

const corpo = z.object({
  decision: z.enum(["confirm", "reject"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "reconciliation.candidate.resolve");
    if (negado) return negado;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new DomainError(400, "corpo_invalido");
    }
    const parsed = corpo.safeParse(body);
    if (!parsed.success) throw new DomainError(400, "decisao_invalida");

    try {
      const resultado = await resolverCandidato(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        parsed.data.decision,
      );
      return NextResponse.json(resultado, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof PromocaoError) throw new DomainError(422, e.motivo);
      throw e;
    }
  });
}
