import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { auditFilter, queryAudit } from "@/lib/audit/query.js";

/**
 * T046 · Consulta da trilha (FR-014, FR-015).
 *
 * Somente leitura, e isso é estrutural: este arquivo exporta apenas `GET`.
 * Não há PUT, PATCH nem DELETE a implementar depois — a ausência é o
 * requisito (FR-014), verificada pelo teste de contrato T058, que falha o
 * build se um desses verbos aparecer em qualquer rota sob `audit`.
 *
 * O recorte por organização e ambiente não é feito aqui: vem da RLS sobre o
 * escopo ativo da sessão. Um Gestor de outro tenant não recebe zero linhas
 * por causa de um `where` — recebe zero linhas porque a política não lhe
 * mostra nada (SR-001).
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "audit.read");
    if (negado) return negado;

    const url = new URL(request.url);
    const num = (v: string | null) => (v === null ? undefined : Number(v));
    const parsed = auditFilter.safeParse({
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
      actorId: url.searchParams.get("actor_id") ?? undefined,
      action: url.searchParams.get("action") ?? undefined,
      deviceId: url.searchParams.get("device_id") ?? undefined,
      site: url.searchParams.get("site") ?? undefined,
      ...(url.searchParams.has("limit") ? { limit: num(url.searchParams.get("limit")) } : {}),
    });
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    const rows = await queryAudit(tx, parsed.data);
    return NextResponse.json(
      { events: rows, scope: { org_id: ctx.orgId, environment_id: ctx.environmentId } },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
