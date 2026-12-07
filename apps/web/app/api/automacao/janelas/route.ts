import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { createWindow, listWindows } from "@/lib/automacao/windows.js";

const createBody = z.object({
  starts_at: z.string().datetime(),
  ends_at: z.string().datetime(),
  justification: z.string().min(5).max(2000),
  risk_scope: z.array(z.string()).optional(),
  rollback_plan_ref: z.string().max(500).nullable().optional(),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.window.read");
    if (denied) return denied;
    return NextResponse.json(await listWindows(tx), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.window.manage");
    if (denied) return denied;
    const parsed = createBody.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }
    try {
      const window = await createWindow(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        {
          starts_at: new Date(parsed.data.starts_at),
          ends_at: new Date(parsed.data.ends_at),
          justification: parsed.data.justification,
          ...(parsed.data.risk_scope !== undefined ? { risk_scope: parsed.data.risk_scope } : {}),
          ...(parsed.data.rollback_plan_ref !== undefined
            ? { rollback_plan_ref: parsed.data.rollback_plan_ref }
            : {}),
        },
        ctx.correlationId,
      );
      return NextResponse.json(window, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof DomainError) {
        return NextResponse.json(
          { error: err.code, code: err.code },
          { status: err.status },
        );
      }
      throw err;
    }
  });
}
