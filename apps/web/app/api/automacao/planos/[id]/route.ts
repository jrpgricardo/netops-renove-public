import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { getPlan, toPlanResponse } from "@/lib/automacao/plans.js";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.read");
    if (denied) return denied;
    const plan = await getPlan(tx, (await params).id);
    if (!plan) return NextResponse.json({ error: "plano_nao_encontrado", code: "not_found" }, { status: 404 });
    return NextResponse.json(toPlanResponse(plan, ctx.principal.role), { headers: { "Cache-Control": "no-store" } });
  });
}
