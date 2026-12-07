import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestIdentity, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { dispararRollback } from "@/lib/automacao/rollback.js";
import { restoreFortiNaoPodeConfirmar } from "@/lib/automacao/f2-fortios-write-binding.js";
import { getExecution, toExecutionResponse } from "@/lib/automacao/serialize.js";

const body = z.object({ reason: z.string().max(1000).optional() });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestIdentity(sql, request, async (ctx) => {
    const denied = await sql.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${ctx.orgId}, true),
                      set_config('app.current_env', ${ctx.environmentId}, true)`;
      return authorize(tx, ctx, "automation.execution.rollback");
    });
    if (denied) return denied;
    const parsed = body.safeParse((await readJson(request).catch(() => ({}))) ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }
    try {
      const criado = await dispararRollback(
        sql,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        {
          userId: ctx.userId,
          principal: {
            role: ctx.principal.role,
            unitRestriction: ctx.principal.unitRestriction,
          },
        },
        (await params).id,
        ctx.correlationId,
        {},
        parsed.data.reason !== undefined ? { motivo: parsed.data.reason } : {},
      );
      const exec = await sql.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${ctx.orgId}, true),
                        set_config('app.current_env', ${ctx.environmentId}, true)`;
        return getExecution(tx, criado.id);
      });
      if (!exec) throw new Error("execução compensatória não encontrada");
      return NextResponse.json(toExecutionResponse(exec), {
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
