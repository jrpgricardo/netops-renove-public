import { NextResponse } from "next/server";
import { decide } from "@/lib/rbac/engine.js";
import { readJson } from "@/lib/api/guard.js";
import { withRequestIdentity } from "@/lib/api/session.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { lerOxidizedDoDispositivo } from "@/lib/devices/oxidized-leitura.js";
import { sql } from "@/lib/db/client.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestIdentity(sql, request, async (ctx) => {
    const escopo = { orgId: ctx.orgId, environmentId: ctx.environmentId };
    const veredito = decide(
      { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      "device.raw_output.read",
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
          params: { action_attempted: "device.raw_output.read", reason: veredito.reason },
          correlationId: ctx.correlationId,
        });
      });
      return NextResponse.json({ error: "acesso_negado" }, { status: 403, headers: semCache });
    }

    const corpo = (await readJson(request)) as {
      oidA?: unknown;
      oidB?: unknown;
      oidView?: unknown;
    };
    const oidA = corpo.oidA === undefined || corpo.oidA === null ? null : corpo.oidA;
    const oidB = corpo.oidB === undefined || corpo.oidB === null ? null : corpo.oidB;
    const oidView = corpo.oidView === undefined || corpo.oidView === null ? null : corpo.oidView;
    if (
      (oidA !== null && typeof oidA !== "string")
      || (oidB !== null && typeof oidB !== "string")
      || (oidView !== null && typeof oidView !== "string")
    ) {
      return NextResponse.json({ error: "requisicao_malformada" }, { status: 400, headers: semCache });
    }

    const resultado = await lerOxidizedDoDispositivo(
      sql,
      escopo,
      {
        userId: ctx.userId,
        principal: { role: ctx.principal.role, unitRestriction: ctx.principal.unitRestriction },
      },
      ctx.correlationId,
      id,
      oidA,
      oidB,
      oidView,
      async ({ escopo: e, correlationId }) =>
        emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["device.raw_output.read"],
          },
          {
            audiencia: process.env.CLAIM_AUDIENCE ?? "",
            correlationId,
            escopo: { orgId: e.orgId, environmentId: e.environmentId },
          },
        ),
    );

    if ("recusado" in resultado) {
      const status = resultado.motivo === "sem_permissao" ? 403 : resultado.motivo === "vinculo_ausente" ? 404 : 422;
      return NextResponse.json({ error: resultado.motivo }, { status, headers: semCache });
    }
    return NextResponse.json(resultado, { headers: semCache });
  });
}
