import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { submitPlan } from "@/lib/automacao/plans.js";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.create");
    if (denied) return denied;
    const plan = await submitPlan(tx, { orgId: ctx.orgId, environmentId: ctx.environmentId }, ctx.userId, (await params).id, ctx.correlationId);
    return NextResponse.json(plan, { headers: { "Cache-Control": "no-store" } });
  });
}
