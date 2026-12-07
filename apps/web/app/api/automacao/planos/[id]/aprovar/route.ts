import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { approvePlan } from "@/lib/automacao/plans.js";

const body = z.object({ justificativa: z.string().min(5).max(1000) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.approve");
    if (denied) return denied;
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: "requisicao_malformada", code: "requisicao_malformada" }, { status: 400 });
    const result = await approvePlan(tx, { orgId: ctx.orgId, environmentId: ctx.environmentId }, ctx.userId, (await params).id, parsed.data.justificativa, ctx.correlationId);
    if (result.denied) return NextResponse.json({ error: "auto_aprovacao_negada", code: "auto_aprovacao_negada" }, { status: 403 });
    return NextResponse.json(result.plan, { headers: { "Cache-Control": "no-store" } });
  });
}
