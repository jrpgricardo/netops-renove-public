import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { criarEvento, type KindEvento, type SeveridadeEvento } from "@/lib/ops/eventos.js";

const semCache = { "Cache-Control": "no-store" } as const;
const KINDS = new Set(["manual", "falha_coleta", "analise", "mudanca"]);
const SEV = new Set(["info", "aviso", "alta"]);

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "incident.update");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      kind?: unknown;
      summary?: unknown;
      source?: unknown;
      severity?: unknown;
      deviceId?: unknown;
      site?: unknown;
      sourceRef?: unknown;
      incidentId?: unknown;
    };
    if (typeof corpo.kind !== "string" || !KINDS.has(corpo.kind)) {
      throw new DomainError(400, "kind_invalido");
    }
    if (typeof corpo.summary !== "string" || !corpo.summary.trim()) {
      throw new DomainError(400, "resumo_obrigatorio");
    }
    if (typeof corpo.source !== "string" || !corpo.source.trim()) {
      throw new DomainError(400, "fonte_obrigatoria");
    }
    if (corpo.severity !== undefined && (typeof corpo.severity !== "string" || !SEV.has(corpo.severity))) {
      throw new DomainError(400, "severidade_invalida");
    }
    const evento = await criarEvento(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      {
        kind: corpo.kind as KindEvento,
        summary: corpo.summary.trim(),
        source: corpo.source.trim(),
        severity: typeof corpo.severity === "string" ? corpo.severity as SeveridadeEvento : "info",
        deviceId: typeof corpo.deviceId === "string" ? corpo.deviceId : null,
        site: typeof corpo.site === "string" ? corpo.site : null,
        sourceRef: typeof corpo.sourceRef === "string" ? corpo.sourceRef : null,
        incidentId: typeof corpo.incidentId === "string" ? corpo.incidentId : null,
      },
    );
    return NextResponse.json({ evento }, { status: 201, headers: semCache });
  });
}
