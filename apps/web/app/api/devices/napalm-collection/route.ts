import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { coletarConjuntoNapalm, type GetterConjunto } from "@/lib/devices/napalm-coleta.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";

const semCache = { "Cache-Control": "no-store" } as const;
const GETTERS = new Set(["facts", "interfaces", "routes", "neighbors"]);

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "device.validate");
    if (negado) return negado;
    const corpo = (await readJson(request)) as {
      getter?: unknown;
      deviceIds?: unknown;
      prefixo?: unknown;
      host?: unknown;
      address?: unknown;
      driver?: unknown;
    };
    if (corpo.host !== undefined || corpo.address !== undefined || corpo.driver !== undefined) {
      throw new DomainError(400, "corpo_nao_permitido");
    }
    if (typeof corpo.getter !== "string" || !GETTERS.has(corpo.getter)) {
      throw new DomainError(400, "getter_invalido");
    }
    const deviceIds = Array.isArray(corpo.deviceIds)
      ? corpo.deviceIds.filter((id): id is string => typeof id === "string")
      : [];
    if (!Array.isArray(corpo.deviceIds) || deviceIds.length !== corpo.deviceIds.length) {
      throw new DomainError(400, "dispositivos_invalidos");
    }
    const prefixo = typeof corpo.prefixo === "string" ? corpo.prefixo : "";
    const audiencia = process.env.CLAIM_AUDIENCE ?? "";
    if (!audiencia) throw new DomainError(503, "canal_interno_indisponivel");
    const resultado = await coletarConjuntoNapalm(
      sql,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      { userId: ctx.userId, principal: ctx.principal },
      ctx.correlationId,
      deviceIds,
      corpo.getter as GetterConjunto,
      prefixo,
      (jti) =>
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
            correlationId: ctx.correlationId,
            escopo: { orgId: ctx.orgId, environmentId: ctx.environmentId },
            jti,
          },
        ),
    );
    if ("recusado" in resultado) throw new DomainError(422, resultado.motivo);
    return NextResponse.json({ linhas: resultado }, { headers: semCache });
  });
}
