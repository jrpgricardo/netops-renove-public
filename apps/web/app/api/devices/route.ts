import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import {
  DestinoNaoAutorizadoError,
  DispositivoInvalidoError,
  EnderecoDuplicadoError,
  entradaDispositivo,
  listarDispositivos,
  registrarDispositivo,
} from "@/lib/devices/registry.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const incluir = new URL(request.url).searchParams.get("incluir_arquivados") === "true";
    const devices = await listarDispositivos(tx, incluir);
    return NextResponse.json({ devices }, { headers: semCache });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.create");
    if (negado) return negado;
    const parsed = entradaDispositivo.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    try {
      const d = await registrarDispositivo(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        parsed.data,
      );
      return NextResponse.json(d, { status: 201, headers: semCache });
    } catch (e) {
      if (e instanceof DispositivoInvalidoError) {
        throw new DomainError(422, `dispositivo_invalido:${e.motivo}`);
      }
      if (e instanceof DestinoNaoAutorizadoError) {
        throw new DomainError(422, "destino_nao_autorizado");
      }
      if (e instanceof EnderecoDuplicadoError) {
        throw new DomainError(409, `endereco_duplicado:${e.existingId}`);
      }
      throw e;
    }
  });
}
