import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { coletarRotasNapalm, lerUltimasRotas } from "@/lib/devices/napalm-coleta.js";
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
    return NextResponse.json({ rotas: await lerUltimasRotas(tx, id) }, { headers: semCache });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.validate");
    if (negado) return negado;
    const corpo = (await readJson(request)) as { prefixo?: unknown };
    if (!corpo || typeof corpo !== "object" || typeof corpo.prefixo !== "string") {
      throw new DomainError(400, "prefixo_obrigatorio");
    }
    if (Object.keys(corpo).some((chave) => chave !== "prefixo")) {
      throw new DomainError(400, "corpo_nao_permitido");
    }
    const audiencia = process.env.CLAIM_AUDIENCE ?? "";
    if (!audiencia) throw new DomainError(503, "canal_interno_indisponivel");
    const resultado = await coletarRotasNapalm(
      sql,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      { userId: ctx.userId, principal: ctx.principal },
      ctx.correlationId,
      id,
      corpo.prefixo,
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
    return NextResponse.json({ rotas: resultado }, { headers: semCache });
  });
}
