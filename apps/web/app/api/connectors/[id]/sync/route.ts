import { NextResponse } from "next/server";
import { decide } from "@/lib/rbac/engine.js";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, withRequestIdentity, DomainError } from "@/lib/api/session.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { executarSyncNautobot } from "@/lib/sync/orchestrate.js";
import { listarExecucoesSync } from "@/lib/sync/types.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";
import { sql } from "@/lib/db/client.js";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "sync.read");
    if (negado) return negado;

    const paramsUrl = new URL(request.url).searchParams;
    const limite = paramsUrl.has("limit") ? Number(paramsUrl.get("limit")) : undefined;
    const offset = paramsUrl.has("offset") ? Number(paramsUrl.get("offset")) : undefined;
    if (
      (limite !== undefined && (!Number.isInteger(limite) || limite < 1)) ||
      (offset !== undefined && (!Number.isInteger(offset) || offset < 0))
    ) {
      throw new DomainError(422, "paginacao_invalida");
    }

    const [conector] = await tx<{ id: string }[]>`
      select id from connector where id = ${id} and status = 'ativo'`;
    if (!conector) {
      throw new DomainError(404, "conector_inexistente");
    }

    const listagem = await listarExecucoesSync(tx, {
      ...(limite !== undefined ? { limite } : {}),
      ...(offset !== undefined ? { offset } : {}),
      connectorId: id,
    });
    return NextResponse.json(
      {
        items: listagem.items.map((e) => ({
          ...e,
          startedAt: e.startedAt.toISOString(),
          finishedAt: e.finishedAt?.toISOString() ?? null,
        })),
        total: listagem.total,
        limit: listagem.limit,
        offset: listagem.offset,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  return withRequestIdentity(sql, request, async (ctx) => {
    const escopo = { orgId: ctx.orgId, environmentId: ctx.environmentId };
    const veredito = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "connector.sync",
    );
    if (!veredito.allowed) {
      await sql.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${ctx.orgId}, true)`;
        await tx`select set_config('app.current_env', ${ctx.environmentId}, true)`;
        await recordAudit(tx, escopo, {
          action: "authz.denied",
          outcome: "negado",
          actorId: ctx.userId,
          targetType: "action",
          targetId: ctx.sessionId,
          params: { action_attempted: "connector.sync", reason: veredito.reason },
          correlationId: ctx.correlationId,
        });
      });
      return NextResponse.json({ error: "acesso_negado" }, { status: 403 });
    }

    const resultado = await executarSyncNautobot(
      sql,
      escopo,
      { userId: ctx.userId, principal: ctx.principal },
      ctx.correlationId,
      id,
      async ({ escopo: e, correlationId }) =>
        emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["connector.sync"],
          },
          {
            audiencia: process.env.CLAIM_AUDIENCE ?? "",
            correlationId,
            escopo: { orgId: e.orgId, environmentId: e.environmentId },
          },
        ),
    );

    if ("recusado" in resultado) {
      const codigo = resultado.motivo === "conector_inexistente" ? 404 : 422;
      throw new DomainError(codigo, resultado.motivo);
    }

    return NextResponse.json(resultado, { headers: { "Cache-Control": "no-store" } });
  });
}
