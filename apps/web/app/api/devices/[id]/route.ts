import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import {
  arquivarDispositivo,
  atualizarDispositivo,
  buscarDispositivo,
  DestinoNaoAutorizadoError,
  DispositivoInvalidoError,
  entradaDispositivo,
  type EntradaDispositivo,
} from "@/lib/devices/registry.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, _request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const d = await buscarDispositivo(tx, id);
    if (!d) throw new DomainError(404, "nao_encontrado");
    return NextResponse.json(d, { headers: semCache });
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
    const parsed = entradaDispositivo.partial().safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const patch = Object.fromEntries(
      Object.entries(parsed.data).filter(([, v]) => v !== undefined),
    ) as Partial<EntradaDispositivo>;
    try {
      const d = await atualizarDispositivo(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        patch,
      );
      if (!d) throw new DomainError(404, "nao_encontrado");
      return NextResponse.json(d, { headers: semCache });
    } catch (e) {
      if (e instanceof DispositivoInvalidoError) {
        throw new DomainError(422, `dispositivo_invalido:${e.motivo}`);
      }
      if (e instanceof DestinoNaoAutorizadoError) {
        throw new DomainError(422, "destino_nao_autorizado");
      }
      throw e;
    }
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const acao = new URL(request.url).searchParams.get("acao");
  if (acao !== "archive") throw new DomainError(400, "requisicao_malformada");

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.archive");
    if (negado) return negado;
    const ok = await arquivarDispositivo(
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
