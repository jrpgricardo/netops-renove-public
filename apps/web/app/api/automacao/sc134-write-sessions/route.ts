import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { criarLivePrecheckRunner } from "@/lib/automacao/routeros-vlan-live-precheck-runner.js";
import {
  assertBaselinePresenteNoSummary,
  SC134_LAB_BASELINE_PROBE_PARAMS,
} from "@/lib/automacao/sc134-lab-baseline.js";
import {
  alvoRequerSessaoEscritaSc134,
  carregarBindingsLabAtivos,
  classificarBindingsLab,
  criarSessaoEscritaSc134,
  listarSessoesEscritaSc134,
} from "@/lib/automacao/sc134-write-session.js";
import { resolvePrincipal } from "@/lib/rbac/principal.js";

/**
 * T1265 — sessão escrita SC-134 (server-side).
 * RBAC: reusa `automation.window.manage` / `.read` (admin+gestor) — sem permissão
 * nova; matriz 0045 documenta o reuso. Nunca cookie/header/env.
 */

const createBody = z
  .object({
    starts_at: z.string().datetime(),
    ends_at: z.string().datetime(),
    justification: z.string().min(5).max(2000),
    backup_ref: z.string().max(500).nullable().optional(),
    /** B-044: obrigatório — sem device_id a sessão não pode liberar execute HW. */
    device_id: z.string().uuid(),
  })
  .strict();

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.window.read");
    if (denied) return denied;
    return NextResponse.json(await listarSessoesEscritaSc134(tx), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.window.manage");
    if (denied) return denied;
    const parsed = createBody.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }
    try {
      const escopo = { orgId: ctx.orgId, environmentId: ctx.environmentId };
      const deviceId = parsed.data.device_id;
      let baselineProbe: (() => Promise<{ ok: true } | { ok: false; codigo: string }>) | undefined;
      const bindings = await carregarBindingsLabAtivos(tx, deviceId);
      const classe = classificarBindingsLab(bindings);
      if (classe.status === "ambiguo") {
        throw new DomainError(409, "binding_lab_ambiguo");
      }
      if (classe.status === "unico" && alvoRequerSessaoEscritaSc134(classe.binding)) {
        const resolved = await resolvePrincipal(
          tx,
          ctx.userId,
          ctx.orgId,
          ctx.environmentId,
        );
        if (!resolved.ok) {
          return NextResponse.json(
            { error: "nao_autorizado", code: "nao_autorizado" },
            { status: 403 },
          );
        }
        const runner = criarLivePrecheckRunner({
          tx,
          escopo,
          ator: {
            userId: ctx.userId,
            principal: {
              role: resolved.role,
              unitRestriction: resolved.unitRestriction,
            },
          },
          correlationId: ctx.correlationId,
        });
        baselineProbe = async () => {
          // RO-only: runner não exige sessão SC-134 (pré-condição T1285).
          // phase=pre + vlan ausente = OK no worker; bridge/ether2 ausentes abortam.
          const live = await runner({
            deviceId,
            phase: "pre",
            params: SC134_LAB_BASELINE_PROBE_PARAMS,
          });
          if (!live.ok) return { ok: false as const, codigo: live.codigo };
          return assertBaselinePresenteNoSummary(live.summary);
        };
      }

      const session = await criarSessaoEscritaSc134(
        tx,
        escopo,
        ctx.userId,
        {
          starts_at: new Date(parsed.data.starts_at),
          ends_at: new Date(parsed.data.ends_at),
          justification: parsed.data.justification,
          ...(parsed.data.backup_ref !== undefined
            ? { backup_ref: parsed.data.backup_ref }
            : {}),
          device_id: deviceId,
        },
        ctx.correlationId,
        { ...(baselineProbe ? { baselineProbe } : {}) },
      );
      return NextResponse.json(session, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof DomainError) {
        return NextResponse.json(
          { error: err.code, code: err.code },
          { status: err.status },
        );
      }
      throw err;
    }
  });
}
