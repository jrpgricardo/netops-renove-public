import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { LAB_CLASSES } from "@/lib/automacao/types.js";
import { listBindings, upsertBinding } from "@/lib/automacao/inventory-lab.js";

/**
 * Incremento 6 (T1031) · `automation_inventory_binding` (D-6-01, D-6-03, FR-112, FR-117).
 *
 * Piloto fechado: só `lab_class` das classes declaradas em `LAB_CLASSES`
 * (simuladores + `lab_routeros_vlan`, ADR-0037). Ausência de binding ativo é
 * `alvo_nao_laboratorio` no pré-check — não aqui, que só lê/grava o vínculo.
 */
const upsertBody = z.object({
  device_id: z.string().uuid(),
  lab_class: z.enum(LAB_CLASSES),
  inventory_name: z.string().min(1),
  active: z.boolean(),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.inventory.binding.read");
    if (denied) return denied;
    return NextResponse.json(await listBindings(tx), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}

export async function PUT(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.inventory.binding.manage");
    if (denied) return denied;

    const parsed = upsertBody.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "schema_invalido", code: "schema_invalido" },
        { status: 422 },
      );
    }

    try {
      const binding = await upsertBinding(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        parsed.data,
        ctx.correlationId,
      );
      return NextResponse.json(binding, {
        status: 200,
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
