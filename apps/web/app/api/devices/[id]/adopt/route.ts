import { NextResponse } from "next/server";
import { z } from "zod";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import {
  adotarCampoDescoberto,
  AdocaoDescobertaError,
} from "@/lib/devices/discovery.js";

const semCache = { "Cache-Control": "no-store" } as const;

const corpoAdocao = z.object({
  field: z.enum(["name", "vendorId", "platformId"]),
  confirm: z.literal(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.update");
    if (negado) return negado;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new DomainError(400, "corpo_invalido");
    }

    const parsed = corpoAdocao.safeParse(body);
    if (!parsed.success) throw new DomainError(400, "confirmacao_obrigatoria");

    try {
      const visao = await adotarCampoDescoberto(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.principal,
        ctx.correlationId,
        id,
        parsed.data.field,
      );
      return NextResponse.json(
        {
          ...visao,
          discovery: visao.discovery
            ? { ...visao.discovery, collectedAt: visao.discovery.collectedAt.toISOString() }
            : null,
        },
        { headers: semCache },
      );
    } catch (e) {
      if (e instanceof AdocaoDescobertaError) {
        throw new DomainError(422, e.motivo);
      }
      throw e;
    }
  });
}
