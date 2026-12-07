import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { criarIncidente, listarIncidentes, type SeveridadeIncidente } from "@/lib/ops/incidentes.js";

const semCache = { "Cache-Control": "no-store" } as const;
const SEV = new Set(["baixa", "media", "alta", "critica"]);

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "incident.read");
    if (negado) return negado;
    return NextResponse.json({ incidentes: await listarIncidentes(tx) }, { headers: semCache });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "incident.create");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      title?: unknown;
      severity?: unknown;
      deviceId?: unknown;
      ticketRef?: unknown;
    };
    if (typeof corpo.title !== "string" || corpo.title.trim().length < 1) {
      throw new DomainError(400, "titulo_obrigatorio");
    }
    if (typeof corpo.severity !== "string" || !SEV.has(corpo.severity)) {
      throw new DomainError(400, "severidade_invalida");
    }
    const deviceId = typeof corpo.deviceId === "string" ? corpo.deviceId : null;
    const ticketRef = typeof corpo.ticketRef === "string" ? corpo.ticketRef : null;
    const incidente = await criarIncidente(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      {
        title: corpo.title.trim().slice(0, 200),
        severity: corpo.severity as SeveridadeIncidente,
        deviceId,
        ticketRef,
      },
    );
    return NextResponse.json({ incidente }, { status: 201, headers: semCache });
  });
}
