import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { hashPassword, WeakPasswordError } from "@/lib/auth/authenticate.js";
import { ROLES } from "@netops/contracts";

/**
 * T036 · Usuários da organização ativa (FR-008, SR-012).
 *
 * Nenhum caminho desta rota lê ou devolve o segredo do usuário (SR-012): o
 * hash entra na criação e nunca sai.
 *
 * A atribuição de perfil NÃO mora aqui: ela está no endereço que o contrato
 * publica, `PUT /api/users/{id}/membership`. Antes da reconciliação do 1A.1
 * havia um `PUT` nesta rota com o usuário no corpo — removido, sem substituto
 * de compatibilidade, porque nenhum consumidor externo o alcançava (B-009).
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

const createInput = z.object({
  login: z.string().trim().toLowerCase().min(3).max(120),
  password: z.string().min(1),
  role: z.enum(ROLES),
  unitRestriction: z.array(z.string().uuid()).default([]),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "user.read");
    if (negado) return negado;
    // Sem password_hash na projeção. SR-012 começa aqui.
    const rows = await tx<
      { id: string; login: string; status: string; role: string; environment_id: string }[]
    >`
      select u.id, u.login, u.status, m.role, m.environment_id
        from user_membership m
        join app_user u on u.id = m.user_id
       where m.org_id = ${ctx.orgId}
       order by u.login`;
    return NextResponse.json({ users: rows }, { headers: NO_STORE });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "user.create");
    if (negado) return negado;

    const parsed = createInput.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const input = parsed.data;

    let hash: string;
    try {
      hash = await hashPassword(input.password);
    } catch (err) {
      // FR-005: o comprimento mínimo é regra publicada, então dizê-lo não
      // vaza nada — mas a senha recebida jamais aparece na resposta.
      if (err instanceof WeakPasswordError) throw new DomainError(400, "segredo_fraco");
      throw err;
    }

    const created = await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "user.create",
        actorId: ctx.userId,
        targetType: "app_user",
        targetId: null,
        params: { login: input.login },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const [row] = await t<{ id: string }[]>`
          insert into app_user (login, password_hash)
          values (${input.login}, ${hash})
          returning id`;
        if (!row) throw new DomainError(409, "conflito");
        await t`
          insert into user_membership (org_id, environment_id, user_id, role, unit_restriction)
          values (${ctx.orgId}, ${ctx.environmentId}, ${row.id}, ${input.role},
                  ${t.array(input.unitRestriction)})`;
        return row;
      },
    ).catch((err: unknown) => {
      if (err instanceof DomainError) throw err;
      // Login já usado: mesma resposta de qualquer outro conflito.
      throw new DomainError(409, "conflito");
    });

    return NextResponse.json({ id: created.id }, { status: 201, headers: NO_STORE });
  });
}
