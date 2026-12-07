import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { listVendorLimits, setVendorLimits } from "@/lib/automacao/vendor-limits.js";

const itemSchema = z.object({
  vendor: z.string().min(1),
  command_class: z.string().min(1),
  allowed: z.boolean(),
});

const putBody = z.object({
  items: z.array(itemSchema),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.vendor_limit.read");
    if (denied) return denied;
    return NextResponse.json(await listVendorLimits(tx), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}

export async function PUT(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.vendor_limit.manage");
    if (denied) return denied;
    const parsed = putBody.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }
    try {
      const result = await setVendorLimits(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        parsed.data.items,
        ctx.correlationId,
      );
      return NextResponse.json(result, {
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
