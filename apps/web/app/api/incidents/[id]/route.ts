import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { lerRaioDeImpacto } from "@/lib/ops/blast-radius.js";
import {
  anexarEvidenciaIncidente,
  atualizarIncidente,
  buscarIncidente,
  comentarIncidente,
  encerrarIncidente,
  listarNotas,
  type EvidenciaIncidente,
  type SeveridadeIncidente,
} from "@/lib/ops/incidentes.js";

const semCache = { "Cache-Control": "no-store" } as const;
const SEV = new Set(["baixa", "media", "alta", "critica"]);
const EVID_KINDS = new Set([
  "oxidized_diff",
  "napalm_coleta",
  "batfish_validation",
  "ops_event",
  "outro",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "incident.read");
    if (negado) return negado;
    const incidente = await buscarIncidente(tx, id);
    if (!incidente) {
      return NextResponse.json({ erro: "incidente_nao_encontrado" }, { status: 404, headers: semCache });
    }
    const notas = await listarNotas(tx, id);
    const raio = await lerRaioDeImpacto(tx, incidente.deviceId, id);
    return NextResponse.json({ incidente, notas, raio }, { headers: semCache });
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const corpo = (await readJson(request)) as {
      severity?: unknown;
      assigneeUserId?: unknown;
      ticketRef?: unknown;
      note?: unknown;
      close?: unknown;
      causeProbable?: unknown;
      actionTaken?: unknown;
      evidence?: unknown;
    };

    if (corpo.close === true) {
      const negado = await authorize(tx, ctx, "incident.close");
      if (negado) return negado;
      if (typeof corpo.causeProbable !== "string" || typeof corpo.actionTaken !== "string") {
        throw new DomainError(400, "encerramento_incompleto");
      }
      const incidente = await encerrarIncidente(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        {
          causeProbable: corpo.causeProbable.trim().slice(0, 2000),
          actionTaken: corpo.actionTaken.trim().slice(0, 2000),
        },
      );
      if (!incidente) throw new DomainError(404, "incidente_nao_encontrado");
      return NextResponse.json({ incidente }, { headers: semCache });
    }

    const negado = await authorize(tx, ctx, "incident.update");
    if (negado) return negado;

    if (corpo.evidence && typeof corpo.evidence === "object" && !Array.isArray(corpo.evidence)) {
      const ev = corpo.evidence as Record<string, unknown>;
      if (typeof ev.kind !== "string" || !EVID_KINDS.has(ev.kind)) {
        throw new DomainError(400, "evidencia_kind_invalido");
      }
      if (typeof ev.label !== "string" || !ev.label.trim()) {
        throw new DomainError(400, "evidencia_label_obrigatorio");
      }
      const incidente = await anexarEvidenciaIncidente(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        {
          kind: ev.kind as EvidenciaIncidente["kind"],
          label: ev.label,
          ...(typeof ev.refId === "string" ? { refId: ev.refId } : {}),
          ...(typeof ev.observedAt === "string" ? { observedAt: ev.observedAt } : {}),
        },
      );
      if (!incidente) throw new DomainError(404, "incidente_nao_encontrado");
      return NextResponse.json({ incidente }, { headers: semCache });
    }

    if (typeof corpo.note === "string" && corpo.note.trim()) {
      const nota = await comentarIncidente(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        corpo.note.trim().slice(0, 4000),
      );
      if (!nota) throw new DomainError(404, "incidente_nao_encontrado");
      return NextResponse.json({ nota }, { headers: semCache });
    }

    if (corpo.severity !== undefined && (typeof corpo.severity !== "string" || !SEV.has(corpo.severity))) {
      throw new DomainError(400, "severidade_invalida");
    }
    const patch: {
      severity?: SeveridadeIncidente;
      assigneeUserId?: string | null;
      ticketRef?: string | null;
    } = {};
    if (typeof corpo.severity === "string") patch.severity = corpo.severity as SeveridadeIncidente;
    if (corpo.assigneeUserId === null || typeof corpo.assigneeUserId === "string") {
      patch.assigneeUserId = corpo.assigneeUserId;
    }
    if (corpo.ticketRef === null || typeof corpo.ticketRef === "string") {
      patch.ticketRef = corpo.ticketRef;
    }
    const incidente = await atualizarIncidente(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      id,
      patch,
    );
    if (!incidente) throw new DomainError(404, "incidente_nao_encontrado");
    return NextResponse.json({ incidente }, { headers: semCache });
  });
}
