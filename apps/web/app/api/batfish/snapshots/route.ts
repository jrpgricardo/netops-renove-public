import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { criarSnapshot, listarSnapshots } from "@/lib/ops/batfish.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "batfish.read");
    if (negado) return negado;
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get("workspaceId");
    if (!workspaceId) throw new DomainError(400, "workspace_obrigatorio");
    return NextResponse.json(
      { snapshots: await listarSnapshots(tx, workspaceId) },
      { headers: semCache },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "batfish.snapshot.create");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      workspaceId?: unknown;
      label?: unknown;
      deviceIds?: unknown;
      sourceNote?: unknown;
      configTexts?: unknown;
    };
    if (typeof corpo.workspaceId !== "string" || !corpo.workspaceId) {
      throw new DomainError(400, "workspace_obrigatorio");
    }
    if (typeof corpo.label !== "string" || !corpo.label.trim()) {
      throw new DomainError(400, "rotulo_obrigatorio");
    }
    const deviceIds = Array.isArray(corpo.deviceIds)
      ? corpo.deviceIds.filter((x): x is string => typeof x === "string")
      : [];
    const configTexts =
      corpo.configTexts &&
      typeof corpo.configTexts === "object" &&
      !Array.isArray(corpo.configTexts)
        ? Object.fromEntries(
            Object.entries(corpo.configTexts as Record<string, unknown>).filter(
              (e): e is [string, string] =>
                typeof e[0] === "string" && typeof e[1] === "string",
            ),
          )
        : undefined;
    try {
      const snapshot = await criarSnapshot(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        {
          workspaceId: corpo.workspaceId,
          label: corpo.label.trim(),
          deviceIds,
          sourceNote: typeof corpo.sourceNote === "string" ? corpo.sourceNote : null,
          ...(configTexts ? { configTexts } : {}),
        },
      );
      return NextResponse.json({ snapshot }, { status: 201, headers: semCache });
    } catch (err) {
      if (err instanceof DomainError) throw err;
      throw new DomainError(400, "snapshot_recusado");
    }
  });
}
