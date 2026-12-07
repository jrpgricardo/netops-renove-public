import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { criarWorkspace, listarWorkspaces } from "@/lib/ops/batfish.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "batfish.read");
    if (negado) return negado;
    return NextResponse.json({ workspaces: await listarWorkspaces(tx) }, { headers: semCache });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "batfish.snapshot.create");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      label?: unknown;
      site?: unknown;
      blockOnCritical?: unknown;
    };
    if (typeof corpo.label !== "string" || !corpo.label.trim()) {
      throw new DomainError(400, "rotulo_obrigatorio");
    }
    const workspace = await criarWorkspace(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      ctx.userId,
      ctx.correlationId,
      {
        label: corpo.label.trim(),
        site: typeof corpo.site === "string" ? corpo.site.trim() || null : null,
        blockOnCritical: corpo.blockOnCritical === true,
      },
    );
    return NextResponse.json({ workspace }, { status: 201, headers: semCache });
  });
}
