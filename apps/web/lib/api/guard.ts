import type postgres from "postgres";
import { NextResponse } from "next/server";
import { CORRELATION_HEADER } from "../observability/correlation.js";
import { decide } from "../rbac/engine.js";
import { recordAudit } from "../audit/writer.js";
import { DomainError, type RequestContext } from "./session.js";

/**
 * Autorização das rotas administrativas (FR-009, FR-010, SR-014).
 *
 * Uma negativa é um evento de segurança: fica registrada na trilha, na mesma
 * transação. Mas o que volta ao cliente é só `acesso_negado` — nem o motivo,
 * nem o recurso alvo, porque a mensagem de erro não pode servir de oráculo
 * sobre o que existe do outro lado.
 */
export async function authorize(
  tx: postgres.TransactionSql,
  ctx: RequestContext,
  action: string,
  target?: { operationalUnitId?: string | null },
): Promise<NextResponse | null> {
  const verdict = decide(
    { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
    action,
    target,
  );
  if (verdict.allowed) return null;

  await recordAudit(
    tx,
    { orgId: ctx.orgId, environmentId: ctx.environmentId },
    {
      action: "authz.denied",
      outcome: "negado",
      actorId: ctx.userId,
      targetType: "action",
      targetId: ctx.sessionId,
      params: { action_attempted: action, reason: verdict.reason },
      correlationId: ctx.correlationId,
    },
  );

  // A negativa é DEVOLVIDA, não lançada: lançar abortaria a transação e
  // levaria junto o registro que acabamos de gravar. Uma recusa que não deixa
  // rastro é exatamente o que FR-009 existe para impedir.
  return NextResponse.json(
    { error: "acesso_negado" },
    { status: 403, headers: { "Cache-Control": "no-store", [CORRELATION_HEADER]: ctx.correlationId } },
  );
}

/** Corpo JSON malformado é 400 sanitizado, nunca o erro do parser. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new DomainError(400, "requisicao_malformada");
  }
}
