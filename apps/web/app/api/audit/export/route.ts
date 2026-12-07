import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditFilter, queryAudit, toCsv } from "@/lib/audit/query.js";
import { recordAudit } from "@/lib/audit/writer.js";

/**
 * T047 · Exportação da trilha (FR-015, SR-002).
 *
 * Duas propriedades que o arquivo inteiro existe para sustentar:
 *
 * 1. **A exportação é ela própria registrada** — e na MESMA transação em que
 *    lê (FR-047). Se o registro falhar, a exportação não acontece: ninguém
 *    leva embora um recorte da trilha sem que a trilha saiba.
 * 2. **O conteúdo exportado é o já mascarado.** Não há caminho aqui que releia
 *    o dado original: `params_masked` foi reduzido pela lista de permissão na
 *    gravação (FR-013). A exportação não pode vazar o que nunca foi gravado.
 *
 * É POST, e não GET, porque produz efeito — o evento `audit.export`. Um GET
 * que grava seria surpresa para qualquer cache, proxy ou pré-carregamento.
 */
export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "audit.export");
    if (negado) return negado;

    const body = (await readJson(request)) as Record<string, unknown>;
    const parsed = auditFilter.safeParse({
      from: body.from,
      to: body.to,
      actorId: body.actor_id,
      action: body.action,
      deviceId: body.device_id,
      site: body.site,
      ...(body.limit === undefined ? {} : { limit: body.limit }),
    });
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    const rows = await queryAudit(tx, parsed.data);

    await recordAudit(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "audit.export",
        outcome: "sucesso",
        actorId: ctx.userId,
        targetType: "audit_log",
        targetId: null,
        params: {
          period_from: parsed.data.from ?? "inicio",
          period_to: parsed.data.to ?? "agora",
          row_count: rows.length,
        },
        correlationId: ctx.correlationId,
      },
    );

    return new NextResponse(toCsv(rows), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="auditoria.csv"',
        "Cache-Control": "no-store",
      },
    });
  });
}
