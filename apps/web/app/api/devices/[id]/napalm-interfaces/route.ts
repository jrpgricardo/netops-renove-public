import { NextResponse } from "next/server";
import { authorize } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { coletarInterfacesNapalm, lerUltimasInterfaces } from "@/lib/devices/napalm-facts.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.read");
    if (negado) return negado;
    const interfaces = await lerUltimasInterfaces(tx, id);
    return NextResponse.json({ interfaces }, { headers: semCache });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const corpo = (await request.text()).trim();
    if (corpo) throw new DomainError(400, "corpo_nao_permitido");
    const negado = await authorize(tx, ctx, "device.validate");
    if (negado) return negado;
    const audiencia = process.env.CLAIM_AUDIENCE ?? "";
    if (!audiencia) throw new DomainError(503, "canal_interno_indisponivel");

    const resultado = await coletarInterfacesNapalm(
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
    if ("recusado" in resultado) throw new DomainError(422, resultado.motivo);
    return NextResponse.json({ interfaces: resultado }, { headers: semCache });
  });
}
