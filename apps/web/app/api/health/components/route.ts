import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { readHealth, PROBE_INTERVAL_MS } from "@/lib/health/probe.js";

/**
 * T064 · Saúde dos componentes, autenticada (FR-036).
 *
 * Esta rota NÃO sonda: ela consulta o último resultado agregado pela sonda
 * interna, que roda a cada 30 segundos por instância. Gravar a cada acesso do
 * operador faria da tela de diagnóstico uma fonte de carga, justamente quando
 * alguém a abre porque a plataforma já está sob estresse.
 *
 * O horário da verificação vem junto, e não como enfeite: sem ele o operador
 * não sabe se está lendo o agora ou um retrato de dez minutos atrás — e
 * frescor de dado é requisito de produto, não detalhe de implementação.
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "health.read");
    if (negado) return negado;

    const h = readHealth();
    return NextResponse.json(
      {
        overall: h.overall,
        checked_at: h.checkedAt,
        stale: h.stale,
        probe_interval_seconds: Math.round(PROBE_INTERVAL_MS / 1000),
        // T169 · Os QUATRO componentes de FR-039, mais o estado de tempo.
        //
        // `trilha` aparece separada de `database` porque a AÇÃO difere: banco
        // fora pede olhar o serviço; trilha fora com banco de pé pede olhar
        // privilégio, disco ou réplica. Uma linha só mandaria o operador para
        // o lugar errado metade das vezes.
        components: {
          database: h.database,
          vault: h.vault,
          worker: h.worker,
          trilha: h.trilha,
          tempo: h.tempo,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
