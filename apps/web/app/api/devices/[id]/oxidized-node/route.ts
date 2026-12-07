import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import {
  buscarVinculo,
  removerVinculo,
  salvarVinculo,
  VinculoInvalidoError,
} from "@/lib/devices/oxidized-vinculo.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const vinculo = await buscarVinculo(tx, id);
    return NextResponse.json({ vinculo }, { headers: semCache });
  });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.update");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      connectorId?: unknown;
      nodeName?: unknown;
      nodeGroup?: unknown;
    };
    if (typeof corpo.connectorId !== "string" || typeof corpo.nodeName !== "string") {
      throw new DomainError(400, "requisicao_malformada");
    }
    if (corpo.nodeGroup !== undefined && corpo.nodeGroup !== null && typeof corpo.nodeGroup !== "string") {
      throw new DomainError(400, "requisicao_malformada");
    }
    try {
      const vinculo = await salvarVinculo(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        corpo.connectorId,
        corpo.nodeName,
        typeof corpo.nodeGroup === "string" ? corpo.nodeGroup : null,
      );
      return NextResponse.json({ vinculo }, { headers: semCache });
    } catch (erro) {
      if (erro instanceof VinculoInvalidoError) {
        throw new DomainError(422, erro.motivo);
      }
      throw erro;
    }
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.update");
    if (negado) return negado;
    const removido = await removerVinculo(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      id,
    );
    if (!removido) throw new DomainError(404, "nao_encontrado");
    return NextResponse.json({ vinculo: null }, { headers: semCache });
  });
}
