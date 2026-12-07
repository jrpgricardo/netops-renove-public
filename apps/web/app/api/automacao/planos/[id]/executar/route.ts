import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestIdentity, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { executePlan } from "@/lib/automacao/execute.js";
import { restoreFortiNaoPodeConfirmar } from "@/lib/automacao/f2-fortios-write-binding.js";

const body = z.object({
  playbook_id: z.string().uuid(),
  window_id: z.string().uuid().nullable().optional(),
  parameters: z.record(z.unknown()).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestIdentity(sql, request, async (ctx) => {
    const denied = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${ctx.orgId}, true),
                      set_config('app.current_env', ${ctx.environmentId}, true)`;
      return authorize(tx, ctx, "automation.plan.execute");
    });
    if (denied) return denied;
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }
    try {
      const exec = await executePlan(
        sql,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        {
          userId: ctx.userId,
          principal: {
            role: ctx.principal.role,
            unitRestriction: ctx.principal.unitRestriction,
          },
        },
        {
          planId: (await params).id,
          playbookId: parsed.data.playbook_id,
          windowId: parsed.data.window_id ?? null,
          ...(parsed.data.parameters !== undefined ? { parameters: parsed.data.parameters } : {}),
        },
        ctx.correlationId,
      );
      return NextResponse.json(exec, {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof DomainError && !restoreFortiNaoPodeConfirmar(err)) {
        return NextResponse.json(
          { error: err.code, code: err.code },
          { status: err.status },
        );
      }
      throw err;
    }
  });
}
