import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { checkPlaybookAlignment } from "@/lib/automacao/alignment.js";

/**
 * Incremento 6 (T1032) · `GET /api/automacao/catalogo/playbooks/{id}/alinhamento`.
 *
 * Gate de drift template/hash/inventário (FR-115). Não é cache de
 * autorização — o launch revalida na própria transação.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.catalog.align.read");
    if (denied) return denied;

    const playbookId = (await params).id;
    if (!z.string().uuid().safeParse(playbookId).success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }

    try {
      const alignment = await checkPlaybookAlignment(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        playbookId,
        ctx.userId,
        ctx.correlationId,
      );
      return NextResponse.json(alignment, {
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
