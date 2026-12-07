import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { assertNotLastAdmin, LastAdminError } from "@/lib/rbac/last-admin.js";
import { ROLES } from "@netops/contracts";

/**
 * T036 · Perfil por ambiente (FR-004, FR-008, FR-011).
 *
 * Endereço canônico da atribuição de perfil, o mesmo que
 * `contracts/product-api-v1.yaml` publica. Até a reconciliação do 1A.1 a
 * operação vivia em `PUT /api/users`, com o usuário no corpo: a funcionalidade
 * existia e era auditada, mas um cliente escrito a partir do contrato recebia
 * 404. O usuário passa a vir do caminho, e o corpo carrega apenas o que muda
 * (ver B-009 em `docs/backlog.md`).
 *
 * `role: null` remove o vínculo naquele ambiente. Remover e rebaixar passam
 * por `assertNotLastAdmin` — a mesma condição que guarda a desativação.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

const membershipInput = z.object({
  environmentId: z.string().uuid(),
  /** `null` remove o vínculo naquele ambiente. */
  role: z.enum(ROLES).nullable(),
  unitRestriction: z.array(z.string().uuid()).default([]),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id: userId } = await context.params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const body = await readJson(request);
    // A permissão depende do efeito: remover vínculo não é o mesmo risco que
    // conceder um. A leitura do papel acontece antes da validação porque a
    // negativa precisa ser registrada sob a ação certa (SR-011).
    const negado = await authorize(
      tx,
      ctx,
      parseRole(body) === null ? "membership.revoke" : "membership.assign",
    );
    if (negado) return negado;

    const parsed = membershipInput.safeParse(body);
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { environmentId, role, unitRestriction } = parsed.data;

    if (!z.string().uuid().safeParse(userId).success) {
      throw new DomainError(400, "requisicao_malformada");
    }

    // A RLS escopa `user_membership` pelo PAR organização+ambiente: gravar em
    // outro ambiente a partir daqui seria recusado pelo WITH CHECK, e viraria
    // um 500 opaco. Recusamos explicitamente — para mexer no perfil de outro
    // ambiente, troque o escopo ativo primeiro (FR-006).
    if (environmentId !== ctx.environmentId) {
      throw new DomainError(409, "fora_do_ambiente_ativo");
    }

    try {
      if (role === null) {
        await assertNotLastAdmin(tx, ctx.orgId, { kind: "remover", userId, environmentId });
      } else if (role !== "admin_plataforma") {
        await assertNotLastAdmin(tx, ctx.orgId, {
          kind: "rebaixar",
          userId,
          environmentId,
          novoPapel: role,
        });
      }
    } catch (err) {
      if (err instanceof LastAdminError) throw new DomainError(409, "ultimo_administrador");
      throw err;
    }

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      role === null
        ? {
            action: "membership.revoke",
            actorId: ctx.userId,
            targetType: "app_user",
            targetId: userId,
            params: { user_id: userId, environment_id: environmentId },
            correlationId: ctx.correlationId,
          }
        : {
            action: "membership.assign",
            actorId: ctx.userId,
            targetType: "app_user",
            targetId: userId,
            params: {
              user_id: userId,
              role,
              environment_id: environmentId,
              unit_restriction: unitRestriction,
            },
            correlationId: ctx.correlationId,
          },
      async (t) => {
        if (role === null) {
          await t`delete from user_membership
                   where org_id = ${ctx.orgId} and environment_id = ${environmentId}
                     and user_id = ${userId}`;
          return;
        }
        await t`
          insert into user_membership (org_id, environment_id, user_id, role, unit_restriction)
          values (${ctx.orgId}, ${environmentId}, ${userId}, ${role}, ${t.array(unitRestriction)})
          on conflict (org_id, environment_id, user_id)
          do update set role = excluded.role, unit_restriction = excluded.unit_restriction`;
      },
    );

    return new NextResponse(null, { status: 204, headers: NO_STORE });
  });
}

function parseRole(body: unknown): string | null {
  const r = (body as { role?: unknown }).role;
  return typeof r === "string" ? r : null;
}
