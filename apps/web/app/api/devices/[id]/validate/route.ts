import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { validarDispositivo } from "@/lib/devices/validate.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.validate");
    if (negado) return negado;

    const audiencia = process.env.CLAIM_AUDIENCE ?? "";
    if (!audiencia) throw new DomainError(503, "canal_interno_indisponivel");

    const resultado = await validarDispositivo(
      sql,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      { userId: ctx.userId, principal: ctx.principal },
      ctx.correlationId,
      id,
      async ({ escopo, correlationId, deviceId, credentialVersion, jti }) =>
        emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["device.validate"],
          },
          {
            audiencia,
            correlationId,
            escopo: { orgId: escopo.orgId, environmentId: escopo.environmentId },
            deviceId,
            credentialVersion,
            jti,
          },
        ),
    );

    if ("recusado" in resultado) {
      if (resultado.motivo.startsWith("limite_de_tentativas")) {
        throw new DomainError(429, "limite_de_tentativas");
      }
      if (resultado.motivo === "validacao_em_andamento") {
        throw new DomainError(409, "validacao_em_andamento");
      }
      if (resultado.motivo === "job_store_unavailable") {
        throw new DomainError(503, "job_store_unavailable");
      }
      throw new DomainError(422, resultado.motivo);
    }

    return NextResponse.json(resultado, { headers: semCache });
  });
}
