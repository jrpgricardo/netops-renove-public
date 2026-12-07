import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";

/**
 * T159/T170 · Transição de estado de alerta, auditada na MESMA transação
 * (FR-043, FR-047).
 *
 * **Um reconhecimento sem registro não prova que alguém viu.** É o ponto
 * inteiro: se a auditoria não puder ser gravada, a transição não acontece —
 * `auditedOperation` grava dentro da transação da operação, e falha ao gravar
 * reverte tudo. Um alerta que aparece como "reconhecido" sem que a trilha diga
 * por quem transformaria o painel em registro sem prova.
 */

export type EstadoAlvo = "reconhecido" | "resolvido";

const PERMISSAO: Record<EstadoAlvo, string> = {
  reconhecido: "alert.acknowledge",
  resolvido: "alert.resolve",
};

/** Transições legítimas. Fora daqui, nada. */
const DE_ONDE: Record<EstadoAlvo, readonly string[]> = {
  // Reconhecer só faz sentido a partir de aberto: reconhecer o já resolvido é
  // retroceder, e alerta não volta atrás.
  reconhecido: ["aberto"],
  // Resolver vale de aberto (viu e já corrigiu) ou de reconhecido.
  resolvido: ["aberto", "reconhecido"],
};

export async function transicionarAlerta(
  request: Request,
  alertId: string,
  alvo: EstadoAlvo,
): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, PERMISSAO[alvo]);
    if (negado) return negado;

    // `for update`: duas pessoas clicando ao mesmo tempo não podem produzir
    // duas transições e dois registros de auditoria para o mesmo movimento.
    const [alerta] = await tx<{ id: string; state: string; component: string }[]>`
      select id, state, component from alert where id = ${alertId} for update`;

    // A RLS já recortou o que é visível: não encontrar significa "não é seu OU
    // não existe", e a resposta é a mesma nos dois casos — distinguir contaria
    // a quem pergunta que o alerta existe em outra organização.
    if (!alerta) throw new DomainError(404, "alerta_nao_encontrado");

    if (alerta.state === alvo) {
      // Repetição não é erro: alguém clicou duas vezes. Mas também não gera
      // segundo registro — a trilha descreve transições, não cliques.
      return NextResponse.json(
        { id: alerta.id, state: alerta.state, changed: false },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!DE_ONDE[alvo].includes(alerta.state)) {
      throw new DomainError(409, "transicao_invalida");
    }

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: alvo === "reconhecido" ? "alert.acknowledge" : "alert.resolve",
        actorId: ctx.userId,
        targetType: "alert",
        targetId: alerta.id,
        params: {
          alert_id: alerta.id,
          alert_kind: alerta.component,
          state_from: alerta.state,
          state_to: alvo,
        },
        correlationId: ctx.correlationId,
      },
      (t) => t`
        update alert
           set state = ${alvo},
               -- A restrição de 0013 amarra estado e data: resolvido tem
               -- resolved_at, os outros não têm.
               resolved_at = ${alvo === "resolvido" ? t`now()` : null}
         where id = ${alerta.id}`,
    );

    return NextResponse.json(
      { id: alerta.id, state: alvo, changed: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
