import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";

/**
 * T205 · Janelas de manutenção declaradas (B-014, ADR-0012, FR-047).
 *
 * **Duas permissões, de propósito.** Declarar uma janela EXCLUI
 * indisponibilidade do cálculo da meta: é poder sobre o número que mede a
 * própria plataforma, e fica com `admin_plataforma` sozinho. Ler é outra coisa
 * — quem acompanha a disponibilidade precisa ver o que a explica, senão vê
 * 99,9% sem poder conferir de onde veio. **Ver a explicação não é poder
 * escrevê-la.**
 *
 * Não existe `PUT`. Alterar uma janela apagaria o `declared_at` que prova a
 * declaração prévia — a base inteira da regra de ADR-0012. Corrigir é excluir e
 * declarar de novo, e as duas operações entram na trilha.
 */

const declaracao = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reason: z.string().min(1).max(500),
});

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "maintenance.read");
    if (negado) return negado;

    // Sem `where org_id`: a RLS recorta. Filtro esquecido devolve vazio, nunca
    // janela de outra organização — e uma janela alheia no cálculo faria a meta
    // de um tenant melhorar por decisão que não é dele.
    const linhas = await tx<
      {
        id: string; starts_at: Date; ends_at: Date; declared_at: Date;
        reason: string; declarado_por: string | null;
      }[]
    >`
      select w.id, w.starts_at, w.ends_at, w.declared_at, w.reason,
             u.login as declarado_por
        from maintenance_window w
        left join app_user u on u.id = w.declared_by
       order by w.starts_at desc
       limit 200`;

    return NextResponse.json(
      {
        windows: linhas.map((l) => ({
          id: l.id,
          starts_at: l.starts_at,
          ends_at: l.ends_at,
          // O "quando declarou" não é enfeite: é ele que distingue a janela
          // legítima daquela que tentou nascer depois do fato.
          declared_at: l.declared_at,
          declared_by: l.declarado_por ?? "desconhecido",
          reason: l.reason,
        })),
      },
      { headers: semCache },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "maintenance.declare");
    if (negado) return negado;

    const parsed = declaracao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { startsAt, endsAt, reason } = parsed.data;

    if (new Date(endsAt) <= new Date(startsAt)) {
      throw new DomainError(422, "intervalo_invalido");
    }
    if (new Date(startsAt) < new Date()) {
      // Recusa ANTES do banco, com código legível. O `CHECK` continua lá e é a
      // garantia — este atalho existe só para a mensagem: uma violação de
      // restrição chegaria como erro interno, e a regra merece ser dita.
      throw new DomainError(422, "declaracao_retroativa");
    }

    let criada: { id: string; declared_at: Date } | undefined;
    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "maintenance.declare",
        actorId: ctx.userId,
        targetType: "maintenance_window",
        params: { operation: "declare", starts_at: startsAt, ends_at: endsAt, reason },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const [linha] = await t<{ id: string; declared_at: Date }[]>`
          insert into maintenance_window
            (org_id, environment_id, starts_at, ends_at, declared_by, reason)
          values (${ctx.orgId}, ${ctx.environmentId}, ${startsAt}, ${endsAt},
                  ${ctx.userId}, ${reason})
          returning id, declared_at`;
        criada = linha;
      },
    );

    return NextResponse.json(
      {
        id: criada!.id,
        starts_at: startsAt,
        ends_at: endsAt,
        declared_at: criada!.declared_at,
        reason,
      },
      { status: 201, headers: semCache },
    );
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "maintenance.declare");
    if (negado) return negado;

    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new DomainError(400, "requisicao_malformada");

    const [janela] = await tx<{ id: string; starts_at: Date; ends_at: Date; reason: string }[]>`
      select id, starts_at, ends_at, reason from maintenance_window where id = ${id}`;
    // A RLS já recortou: não encontrar significa "não é sua OU não existe", e a
    // resposta é a mesma nos dois casos.
    if (!janela) throw new DomainError(404, "janela_nao_encontrada");

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "maintenance.declare",
        actorId: ctx.userId,
        targetType: "maintenance_window",
        targetId: id,
        // Excluir DEVOLVE o período ao cálculo: a operação aumenta a
        // indisponibilidade medida. O intervalo vai no registro porque, depois
        // da remoção, ele não existe em lugar nenhum.
        params: {
          operation: "delete",
          window_id: id,
          starts_at: janela.starts_at.toISOString(),
          ends_at: janela.ends_at.toISOString(),
          reason: janela.reason,
        },
        correlationId: ctx.correlationId,
      },
      (t) => t`delete from maintenance_window where id = ${id}`,
    );

    return NextResponse.json({ id, deleted: true }, { headers: semCache });
  });
}
