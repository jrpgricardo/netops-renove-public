import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { getExecution, toExecutionResponse } from "@/lib/automacao/serialize.js";
import { lerIntencaoDaExecucao } from "@/lib/automacao/rollback-intent.js";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.execution.read");
    if (denied) return denied;
    const exec = await getExecution(tx, (await params).id);
    if (!exec) {
      return NextResponse.json(
        { error: "execucao_nao_encontrada", code: "not_found" },
        { status: 404 },
      );
    }
    const rollbackIntent = await lerIntencaoDaExecucao(tx, exec.id);
    return NextResponse.json(
      { ...toExecutionResponse(exec), rollback_intent: rollbackIntent },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
