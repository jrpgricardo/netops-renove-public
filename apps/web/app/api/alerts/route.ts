import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";

/**
 * T170 · Lista de alertas do escopo ativo (FR-043).
 *
 * **A LACUNA TEMPORAL APARECE.** Alertas cujo evento de auditoria ainda não pôde
 * ser gravado vêm marcados, com o intervalo em que a trilha esteve fora. Uma
 * lista que os apresentasse como qualquer outro esconderia exatamente o período
 * que o operador precisa investigar — e ele concluiria que nada houve.
 *
 * O estado de entrega vem junto porque quem investiga um alerta perdido precisa
 * distinguir os quatro desfechos: saiu, falhou, está tentando, desistiu.
 * "Não houve alerta" e "houve e não chegou" pedem ações diferentes.
 *
 * A RLS faz o recorte. Não há `where org_id` aqui, e é o ponto: filtro
 * esquecido devolve conjunto vazio, nunca dado de outra organização. Alertas de
 * escopo de sistema ficam visíveis por decisão explícita da política (0013) —
 * um alerta que ninguém vê não alerta ninguém.
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "alert.read");
    if (negado) return negado;

    const linhas = await tx<
      {
        id: string;
        component: string;
        severity: string;
        state: string;
        scope: string;
        runbook_ref: string;
        first_seen_at: Date;
        resolved_at: Date | null;
        audit_pending: boolean;
        delivery_state: string | null;
        delivery_attempts: number;
        delivery_error_kind: string | null;
      }[]
    >`
      select a.id, a.component, a.severity, a.state,
             case when a.org_id is null then 'sistema' else 'organizacao' end as scope,
             a.runbook_ref, a.first_seen_at, a.resolved_at, a.audit_pending,
             d.state        as delivery_state,
             coalesce(d.attempt, 0) as delivery_attempts,
             d.error_kind   as delivery_error_kind
        from alert a
        -- A ÚLTIMA tentativa por alerta: as anteriores contam a história, mas a
        -- pergunta da tela é "e agora, chegou?".
        left join lateral (
          select state, attempt, error_kind
            from webhook_delivery w
           where w.alert_id = a.id
           order by w.attempt desc
           limit 1
        ) d on true
       order by a.first_seen_at desc
       limit 200`;

    return NextResponse.json(
      {
        alerts: linhas.map((l) => ({
          id: l.id,
          component: l.component,
          severity: l.severity,
          state: l.state,
          scope: l.scope,
          runbook_ref: l.runbook_ref,
          first_seen_at: l.first_seen_at,
          resolved_at: l.resolved_at,
          // A marca da lacuna, explícita e com rótulo pronto (Princípio VII):
          // a tela não precisa inventar como dizer o que ainda não foi à trilha.
          audit_gap: l.audit_pending,
          audit_gap_label: l.audit_pending
            ? "registro de auditoria pendente — a trilha esteve indisponível quando este alerta ocorreu"
            : null,
          delivery: {
            state: l.delivery_state ?? "nao_enviado",
            attempts: l.delivery_attempts,
            error_kind: l.delivery_error_kind,
            label: rotuloEntrega(l.delivery_state, l.delivery_attempts),
          },
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

/** Rótulo textual, além do estado — cor sozinha não comunica (Princípio VII). */
function rotuloEntrega(estado: string | null, tentativas: number): string {
  switch (estado) {
    case "entregue":
      return "entregue ao destino";
    case "pendente":
      return `tentando entregar (tentativa ${tentativas})`;
    case "falhou":
      return `falhou na tentativa ${tentativas}; nova tentativa programada`;
    case "desistiu":
      return `não entregue após ${tentativas} tentativas — o alerta permanece aqui`;
    default:
      return "sem destino de webhook configurado para este escopo";
  }
}
