import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { createPlan, listPlans, toPlanResponse } from "@/lib/automacao/plans.js";
import type { PlanStatus } from "@/lib/automacao/types.js";

const input = z
  .object({
    intencao: z.string().min(10).max(2000),
    dispositivo_id: z.string().uuid(),
  })
  .strict(); // ADR-0039 C — rejeita sod_policy e qualquer campo extra do cliente.
const statuses = new Set<PlanStatus>([
  "rascunho", "aguardando_aprovacao", "requer_revisao", "aprovado", "reprovado", "expirado", "cancelado",
  "em_execucao", "executado", "executado_parcial", "falhou", "pos_checagem_falhou", "cancelado_execucao",
]);

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.read");
    if (denied) return denied;
    const url = new URL(request.url);
    const rawStatus = url.searchParams.get("status");
    const status = rawStatus && statuses.has(rawStatus as PlanStatus) ? rawStatus as PlanStatus : null;
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
    const listed = await listPlans(tx, status, page);
    return NextResponse.json(
      {
        items: listed.items.map((p) => toPlanResponse(p, ctx.principal.role)),
        total: listed.total,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.plan.create");
    if (denied) return denied;
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) return NextResponse.json({ error: "requisicao_malformada", code: "requisicao_malformada" }, { status: 400 });
    const plan = await createPlan(tx, { orgId: ctx.orgId, environmentId: ctx.environmentId }, ctx.userId, parsed.data.intencao, parsed.data.dispositivo_id, ctx.correlationId);
    return NextResponse.json(plan, { status: 202, headers: { "Cache-Control": "no-store" } });
  });
}
