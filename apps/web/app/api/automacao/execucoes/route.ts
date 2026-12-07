import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { resumirIntencoesSemDesfecho } from "@/lib/automacao/rollback-intent.js";
import { lerConsultaExecucoes, listExecutions, toExecutionResponse } from "@/lib/automacao/serialize.js";

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.execution.read");
    if (denied) return denied;
    const consulta = lerConsultaExecucoes(new URL(request.url));
    if (!consulta.ok) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const { items, total } = await listExecutions(tx, consulta.page, consulta.filtro);
    const semDesfecho = await resumirIntencoesSemDesfecho(tx);
    return NextResponse.json(
      {
        items: items.map(toExecutionResponse),
        total,
        intencoes_sem_desfecho: semDesfecho.map((linha) => ({
          status: linha.status,
          total: linha.total,
          mais_antiga: new Date(linha.mais_antiga).toISOString(),
          atualizada_em: new Date(linha.atualizada_em).toISOString(),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
