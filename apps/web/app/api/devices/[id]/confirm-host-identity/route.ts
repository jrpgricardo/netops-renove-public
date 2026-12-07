import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import {
  buscarIdentidadeHost,
  confirmarIdentidadeHost,
  ConfirmacaoHostError,
} from "@/lib/devices/host-identity.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, _request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const info = await buscarIdentidadeHost(tx, id);
    if (!info) throw new DomainError(404, "nao_encontrado");
    return NextResponse.json(info, { headers: semCache });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.host_identity.confirm");
    if (negado) return negado;

    try {
      const info = await confirmarIdentidadeHost(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.principal,
        ctx.correlationId,
        id,
      );
      return NextResponse.json(info, { headers: semCache });
    } catch (e) {
      if (e instanceof ConfirmacaoHostError) {
        throw new DomainError(422, e.motivo);
      }
      throw e;
    }
  });
}
