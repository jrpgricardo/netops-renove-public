import { NextResponse } from "next/server";
import { z } from "zod";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { promoverDispositivo, PromocaoError } from "@/lib/sync/promote.js";

const corpoPromocao = z.object({
  nautobotExternalId: z.string().min(1),
  name: z.string().min(1),
  site: z.string(),
  managementAddress: z.string().min(1),
  manufacturer: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  serial: z.string().nullable().optional(),
  confirm: z.literal(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.promote");
    if (negado) return negado;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new DomainError(400, "corpo_invalido");
    }
    const parsed = corpoPromocao.safeParse(body);
    if (!parsed.success) throw new DomainError(400, "confirmacao_obrigatoria");

    try {
      const resultado = await promoverDispositivo(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        {
          ...parsed.data,
          manufacturer: parsed.data.manufacturer ?? null,
          model: parsed.data.model ?? null,
          serial: parsed.data.serial ?? null,
        },
      );
      return NextResponse.json(resultado, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof PromocaoError) throw new DomainError(422, e.motivo);
      throw e;
    }
  });
}
