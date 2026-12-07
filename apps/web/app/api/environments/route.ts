import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { environmentInput } from "@/lib/scope/models.js";
import { guardEnvironmentArchive, BlockedByDependencyError } from "@/lib/scope/archive-guard.js";

/**
 * T034 · Ambientes da organização ativa (FR-002, FR-011).
 *
 * A RLS já restringe as linhas ao par ativo; o filtro por `org_id` abaixo é o
 * segundo cadeado, não o primeiro. Nenhuma consulta aqui depende de o chamador
 * ter mandado o escopo certo — ele nem manda escopo.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "environment.read");
    if (negado) return negado;
    const rows = await tx<
      { id: string; name: string; slug: string; kind: string; status: string }[]
    >`
      select id, name, slug, kind, status
        from environment
       where org_id = ${ctx.orgId}
       order by name`;
    return NextResponse.json({ environments: rows }, { headers: NO_STORE });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "environment.create");
    if (negado) return negado;

    const parsed = environmentInput.safeParse(await readJson(request));
    // A mensagem do zod descreve o CAMPO, nunca o valor recebido.
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const input = parsed.data;

    const created = await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "environment.create",
        actorId: ctx.userId,
        targetType: "environment",
        targetId: null,
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const [row] = await t<{ id: string }[]>`
          insert into environment (org_id, name, slug, kind)
          values (${ctx.orgId}, ${input.name}, ${input.slug}, ${input.kind})
          returning id`;
        if (!row) throw new DomainError(409, "conflito");
        return row;
      },
    ).catch((err: unknown) => {
      // Nome ou slug já usados na organização: 409 sem ecoar o valor.
      if (err instanceof DomainError) throw err;
      throw new DomainError(409, "conflito");
    });

    return NextResponse.json({ id: created.id }, { status: 201, headers: NO_STORE });
  });
}

/** FR-002 + FR-050: arquivar exige que nada dependa do ambiente. */
export async function PATCH(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "environment.archive");
    if (negado) return negado;

    const id = ((await readJson(request)) as { id?: unknown }).id;
    if (typeof id !== "string") throw new DomainError(400, "requisicao_malformada");

    // Só o ambiente ATIVO pode ser arquivado. Fora dele a RLS esconderia as
    // credenciais do ambiente alvo, `guardEnvironmentArchive` veria zero
    // dependências e FR-050 passaria batido — um arquivamento aparentemente
    // limpo sobre um ambiente que ainda tem credencial viva.
    if (id !== ctx.environmentId) throw new DomainError(409, "fora_do_ambiente_ativo");

    // FR-002: a organização não pode ficar sem nenhum ambiente ativo.
    const [restantes] = await tx<{ n: number }[]>`
      select count(*)::int as n from environment
       where org_id = ${ctx.orgId} and status = 'ativo' and id <> ${id}`;
    if (!restantes || restantes.n === 0) throw new DomainError(409, "ultimo_ambiente_ativo");

    try {
      await guardEnvironmentArchive(tx, id);
    } catch (err) {
      if (err instanceof BlockedByDependencyError) {
        // O que impede é informação operacional legítima: sem ela o operador
        // não sabe o que resolver. Os itens já vêm sem segredo.
        return NextResponse.json(
          { error: "bloqueado_por_dependencia", blockers: err.blockers },
          { status: 409, headers: NO_STORE },
        );
      }
      throw err;
    }

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "environment.archive",
        actorId: ctx.userId,
        targetType: "environment",
        targetId: id,
        params: { environment_id: id },
        correlationId: ctx.correlationId,
      },
      (t) => t`update environment set status = 'arquivado' where id = ${id}`,
    );

    return new NextResponse(null, { status: 204, headers: NO_STORE });
  });
}
