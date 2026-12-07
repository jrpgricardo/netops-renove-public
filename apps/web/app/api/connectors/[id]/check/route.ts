import { NextResponse } from "next/server";
import { decide } from "@/lib/rbac/engine.js";
import { withRequestIdentity, DomainError } from "@/lib/api/session.js";
import { verificarConector } from "@/lib/connectors/check.js";
import { sql } from "@/lib/db/client.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";
import { recordAudit } from "@/lib/audit/writer.js";

/**
 * T326 · Disparar a verificação (FR-028).
 *
 * **`connector.check` NÃO é herdada de `connector.read`.** Ler o estado
 * registrado é consulta; disparar a verificação **consome a credencial e alcança
 * a rede do cliente**. São poderes diferentes, e a matriz os separa: `gestor`
 * acompanha, `engenheiro` e `admin_plataforma` verificam.
 *
 * **Nenhum segredo aparece na resposta.** O que volta é estado, duração e erro
 * já sanitizado — o mesmo que foi gravado. Não há campo, nem em erro, nem em
 * modo de diagnóstico, que devolva o valor da credencial (ADR-0016).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  return withRequestIdentity(sql, request, async (ctx) => {
    const escopo = { orgId: ctx.orgId, environmentId: ctx.environmentId };

    // A autorização acontece aqui e DE NOVO dentro da ponte (guarda 1). A
    // repetição é deliberada: a ponte é o caminho de leitura de segredo, e ela
    // não pode depender de quem a chama ter checado antes.
    const veredito = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "connector.check",
    );
    if (!veredito.allowed) {
      // A negativa é evento de segurança e precisa sobreviver à resposta: é
      // gravada e comitada, nunca lançada de dentro de uma transação que
      // reverte (Constitution).
      await sql.begin(async (tx) => {
        await tx`select set_config('app.current_org', ${ctx.orgId}, true)`;
        await tx`select set_config('app.current_env', ${ctx.environmentId}, true)`;
        await recordAudit(tx, escopo, {
          action: "authz.denied",
          outcome: "negado",
          actorId: ctx.userId,
          targetType: "action",
          targetId: ctx.sessionId,
          params: { action_attempted: "connector.check", reason: veredito.reason },
          correlationId: ctx.correlationId,
        });
      });
      return NextResponse.json({ error: "acesso_negado" }, { status: 403 });
    }

    const resultado = await verificarConector(
      sql,
      escopo,
      { userId: ctx.userId, principal: { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction } },
      ctx.correlationId,
      id,
      async ({ escopo: e, correlationId }) =>
        emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["connector.check"],
          },
          {
            audiencia: process.env.CLAIM_AUDIENCE ?? "",
            correlationId,
            // O escopo vai na claim ASSINADA — nunca no corpo (T216, FR-020).
            escopo: { orgId: e.orgId, environmentId: e.environmentId },
          },
        ),
    );

    if ("recusado" in resultado) {
      const conhecido = resultado.motivo === "conector_inexistente" ? 404 : 422;
      throw new DomainError(conhecido, resultado.motivo);
    }

    return NextResponse.json(
      {
        connector_id: resultado.connectorId,
        state: resultado.estado,
        duration_ms: resultado.duracaoMs,
        sanitized_error: resultado.erroSanitizado,
        consecutive_failures: resultado.falhasConsecutivas,
        alert_opened: resultado.alertaAberto,
        alert_resolved: resultado.alertaResolvido,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
