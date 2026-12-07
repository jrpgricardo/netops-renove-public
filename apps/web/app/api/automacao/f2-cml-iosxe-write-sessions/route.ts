import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import {
  criarSessaoEscritaF2CmlIosxe,
  listarSessoesEscritaF2CmlIosxe,
} from "@/lib/automacao/f2-cml-iosxe-write-session.js";

/**
 * SC-CML-IOSXE-W — sessão escrita F2 CML IOS-XE (server-side).
 * RBAC: reusa `automation.window.manage` / `.read` — ≠ rotas SC-134.
 */

const createBody = z
  .object({
    starts_at: z.string().datetime(),
    ends_at: z.string().datetime(),
    justification: z.string().min(5).max(2000),
    backup_ref: z.string().max(500).nullable().optional(),
    /** B-044-F2: obrigatório — sem device_id a sessão não pode liberar execute HW. */
    device_id: z.string().uuid(),
  })
  .strict();

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.window.read");
    if (denied) return denied;
    return NextResponse.json(await listarSessoesEscritaF2CmlIosxe(tx), {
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
      const session = await criarSessaoEscritaF2CmlIosxe(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        {
          starts_at: new Date(parsed.data.starts_at),
          ends_at: new Date(parsed.data.ends_at),
          justification: parsed.data.justification,
          ...(parsed.data.backup_ref !== undefined
            ? { backup_ref: parsed.data.backup_ref }
            : {}),
          device_id: parsed.data.device_id,
        },
        ctx.correlationId,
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
