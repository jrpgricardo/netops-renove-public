import { NextResponse } from "next/server";
import { z } from "zod";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import {
  listarDestinos,
  registrarDestino,
  removerDestino,
} from "@/lib/destinations/manage.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

const entrada = z.object({
  kind: z.enum(["host", "prefix", "domain"]),
  value: z.string().min(1).max(512),
  priority: z.number().int().optional(),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "destination.read");
    if (negado) return negado;
    const destinos = await listarDestinos(tx);
    return NextResponse.json({ destinations: destinos }, { headers: semCache });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "destination.manage");
    if (negado) return negado;
    const parsed = entrada.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { kind, value, priority } = parsed.data;
    const d = await registrarDestino(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      priority !== undefined ? { kind, value, priority } : { kind, value },
    );
    return NextResponse.json(d, { status: 201, headers: semCache });
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "destination.manage");
    if (negado) return negado;
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new DomainError(400, "requisicao_malformada");
    const ok = await removerDestino(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      id,
    );
    if (!ok) throw new DomainError(404, "nao_encontrado");
    return new NextResponse(null, { status: 204, headers: semCache });
  });
}
