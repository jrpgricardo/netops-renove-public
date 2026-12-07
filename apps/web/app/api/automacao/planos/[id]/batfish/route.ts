/**
 * B-046 · Batfish na jornada do plano (somente leitura + disparo associado).
 * Exige automation.plan.read + batfish.read (GET) / batfish.validate (POST).
 */
import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { DomainError, withRequestContext } from "@/lib/api/session.js";
import { sql } from "@/lib/db/client.js";
import { getPlan } from "@/lib/automacao/plans.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import { transitFromEnv } from "@/lib/identity/transit.js";
import {
  estadoGate,
  listarValidacoesPorPlano,
  listarWorkspaces,
  solicitarValidacao,
  type CasoBatfish,
} from "@/lib/ops/batfish.js";

const semCache = { "Cache-Control": "no-store" } as const;
const CASOS = new Set(["reachability", "rota", "interface_critica"]);

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctxRoute: Ctx): Promise<Response> {
  const { id: planId } = await ctxRoute.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negadoPlano = await authorize(tx, ctx, "automation.plan.read");
    if (negadoPlano) return negadoPlano;
    const negadoBf = await authorize(tx, ctx, "batfish.read");
    if (negadoBf) return negadoBf;

    const plano = await getPlan(tx, planId);
    if (!plano) throw new DomainError(404, "plano_nao_encontrado");

    const validations = await listarValidacoesPorPlano(tx, planId);
    const workspaces = await listarWorkspaces(tx, 20);
    const ultima = validations[0] ?? null;
    const blockOnCritical = workspaces.some((w) => w.blockOnCritical);
    const gate = estadoGate(blockOnCritical, ultima);

    return NextResponse.json(
      {
        plan_id: planId,
        validations,
        gate,
        limitations_note:
          "Resultado Batfish com limitações do motor lab; não substitui validação em produção.",
        workspaces: workspaces.map((w) => ({
          id: w.id,
          label: w.label,
          blockOnCritical: w.blockOnCritical,
        })),
      },
      { headers: semCache },
    );
  });
}

export async function POST(request: Request, ctxRoute: Ctx): Promise<Response> {
  const { id: planId } = await ctxRoute.params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negadoPlano = await authorize(tx, ctx, "automation.plan.read");
    if (negadoPlano) return negadoPlano;
    const negadoBf = await authorize(tx, ctx, "batfish.validate");
    if (negadoBf) return negadoBf;

    const plano = await getPlan(tx, planId);
    if (!plano) throw new DomainError(404, "plano_nao_encontrado");

    const corpo = (await readJson(request)) as {
      workspaceId?: unknown;
      snapshotId?: unknown;
      caseKind?: unknown;
      caseParams?: unknown;
    };
    if (typeof corpo.workspaceId !== "string" || !corpo.workspaceId) {
      throw new DomainError(400, "workspace_obrigatorio");
    }
    if (typeof corpo.snapshotId !== "string" || !corpo.snapshotId) {
      throw new DomainError(400, "snapshot_obrigatorio");
    }
    if (typeof corpo.caseKind !== "string" || !CASOS.has(corpo.caseKind)) {
      throw new DomainError(400, "caso_invalido");
    }
    const rawParams =
      corpo.caseParams && typeof corpo.caseParams === "object" && !Array.isArray(corpo.caseParams)
        ? (corpo.caseParams as Record<string, unknown>)
        : {};
    const caseParams = {
      ...(typeof rawParams.src === "string" ? { src: rawParams.src.slice(0, 120) } : {}),
      ...(typeof rawParams.dst === "string" ? { dst: rawParams.dst.slice(0, 120) } : {}),
      ...(typeof rawParams.interface === "string"
        ? { interface: rawParams.interface.slice(0, 120) }
        : {}),
    };
    try {
      const audiencia = process.env.CLAIM_AUDIENCE ?? "";
      let claim: string | null = null;
      if (audiencia) {
        claim = await emitirClaim(
          transitFromEnv(),
          {
            ok: true,
            id: "netops-web",
            name: process.env.APP_SERVICE_NAME ?? "netops-web",
            authorizedActions: ["batfish.validate"],
          },
          {
            audiencia,
            correlationId: ctx.correlationId,
            escopo: { orgId: ctx.orgId, environmentId: ctx.environmentId },
          },
        );
      }
      const validation = await solicitarValidacao(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        {
          workspaceId: corpo.workspaceId,
          snapshotId: corpo.snapshotId,
          caseKind: corpo.caseKind as CasoBatfish,
          caseParams,
          planId,
          claim,
        },
      );
      return NextResponse.json({ validation }, { status: 201, headers: semCache });
    } catch (err) {
      if (err instanceof Error && err.message === "snapshot_nao_encontrado") {
        throw new DomainError(404, "snapshot_nao_encontrado");
      }
      if (err instanceof Error && err.message === "plano_nao_encontrado") {
        throw new DomainError(404, "plano_nao_encontrado");
      }
      throw err;
    }
  });
}
