import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { cancelPlan } from "@/lib/automacao/plans.js";

const body = z.object({ motivo: z.string().max(500).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.cancel");
    if (denied) return denied;
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: "requisicao_malformada", code: "requisicao_malformada" }, { status: 400 });
    const plan = await cancelPlan(tx, { orgId: ctx.orgId, environmentId: ctx.environmentId }, ctx.userId, (await params).id, parsed.data.motivo, ctx.correlationId, ctx.principal.role);
    return NextResponse.json(plan, { headers: { "Cache-Control": "no-store" } });
  });
}
