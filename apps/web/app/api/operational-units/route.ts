import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { operationalUnitInput } from "@/lib/scope/models.js";

/**
 * T035 · Unidades operacionais (FR-003).
 *
 * Arquivar uma unidade NÃO remove os ativos associados: eles ficam sem
 * unidade. A alternativa — apagar em cascata — trocaria uma reorganização
 * administrativa por perda de dado operacional.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "unit.read");
    if (negado) return negado;
    const rows = await tx<{ id: string; name: string; status: string }[]>`
      select id, name, status from operational_unit
       where org_id = ${ctx.orgId}
       order by name`;
    return NextResponse.json({ units: rows }, { headers: NO_STORE });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "unit.create");
    if (negado) return negado;

    const parsed = operationalUnitInput.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    const created = await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "unit.create",
        actorId: ctx.userId,
        targetType: "operational_unit",
        targetId: null,
        params: { name: parsed.data.name },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const [row] = await t<{ id: string }[]>`
          insert into operational_unit (org_id, name)
          values (${ctx.orgId}, ${parsed.data.name})
          returning id`;
        if (!row) throw new DomainError(409, "conflito");
        return row;
      },
    ).catch((err: unknown) => {
      if (err instanceof DomainError) throw err;
      throw new DomainError(409, "conflito");
    });

    return NextResponse.json({ id: created.id }, { status: 201, headers: NO_STORE });
  });
}

/** Arquiva preservando os ativos: a associação é desfeita, o ativo permanece. */
export async function PATCH(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "unit.archive");
    if (negado) return negado;

    const id = ((await readJson(request)) as { id?: unknown }).id;
    if (typeof id !== "string") throw new DomainError(400, "requisicao_malformada");

    const desassociados = await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "unit.archive",
        actorId: ctx.userId,
        targetType: "operational_unit",
        targetId: id,
        params: { unit_id: id },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const soltos = await t<{ id: string }[]>`
          update credential set operational_unit_id = null
           where operational_unit_id = ${id}
           returning id`;
        await t`update operational_unit set status = 'arquivada' where id = ${id}
                  and org_id = ${ctx.orgId}`;
        return soltos.length;
      },
    );

    return NextResponse.json(
      { archived: id, assets_unlinked: desassociados },
      { headers: NO_STORE },
    );
  });
}
