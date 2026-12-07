import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { revokeAllForUser } from "@/lib/auth/session.js";
import { assertNotLastAdmin, LastAdminError } from "@/lib/rbac/last-admin.js";
import { guardUserDeactivate, BlockedByDependencyError } from "@/lib/scope/archive-guard.js";

/**
 * T068 · Desativação de usuário (FR-007, FR-011, FR-050, SC-021).
 *
 * Três guardas, na ordem em que importam:
 *
 *   1. **Dependência** (FR-050): usuário responsável por credencial ativa é
 *      recusado, com a lista do que impede. Desativar quem responde por um
 *      segredo deixaria a credencial sem dono — não é vazamento, mas é uma
 *      credencial órfã que ninguém sabe quem rotaciona.
 *   2. **Último administrador** (FR-011): recusa se a organização ficaria sem
 *      `admin_plataforma` em algum par. `assertNotLastAdmin` com `desativar`
 *      alcança TODOS os pares do usuário, não só o ativo — porque a
 *      desativação também alcança todos.
 *   3. **Revogação imediata** (FR-007): as sessões ativas morrem na mesma
 *      transação. Não basta marcar o usuário: uma sessão viva de conta
 *      desativada é acesso concedido a quem já foi removido.
 *
 * A ordem é deliberada — as duas recusas vêm ANTES de qualquer escrita, para
 * que uma desativação recusada não deixe sessão revogada pelo caminho.
 *
 * `resolveSession` já derruba sessão de usuário desativado na requisição
 * seguinte; a revogação aqui fecha a janela entre a desativação e essa
 * próxima requisição, que numa sessão ociosa poderia durar minutos.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "user.deactivate");
    if (negado) return negado;

    // A RLS restringe `user_membership` ao par ativo; um usuário sem vínculo
    // no escopo simplesmente não aparece, e a resposta é a de inexistente.
    const [alvo] = await tx<{ user_id: string; status: string }[]>`
      select m.user_id, u.status
        from user_membership m join app_user u on u.id = m.user_id
       where m.user_id = ${id} and m.org_id = ${ctx.orgId}
       limit 1`;
    if (!alvo) throw new DomainError(404, "nao_encontrado");
    if (alvo.status !== "ativo") throw new DomainError(409, "usuario_ja_desativado");

    // Desativar a si mesmo derrubaria a própria sessão no meio da operação, e
    // deixaria o administrador sem caminho de volta se fosse o único.
    if (id === ctx.userId) throw new DomainError(409, "nao_pode_desativar_a_si_mesmo");

    try {
      await guardUserDeactivate(tx, id);
    } catch (err) {
      if (err instanceof BlockedByDependencyError) {
        // O que impede é informação operacional legítima: sem ela o
        // administrador não sabe o que resolver. Os itens já vêm sem segredo.
        return NextResponse.json(
          { error: "bloqueado_por_dependencia", blockers: err.blockers },
          { status: 409, headers: NO_STORE },
        );
      }
      throw err;
    }

    try {
      await assertNotLastAdmin(tx, ctx.orgId, { kind: "desativar", userId: id });
    } catch (err) {
      if (err instanceof LastAdminError) throw new DomainError(409, "ultimo_administrador");
      throw err;
    }

    // Sequência explícita em vez de `auditedOperation`: a lista de permissão
    // de `user.deactivate` declara `sessions_revoked`, e esse número só existe
    // DEPOIS da revogação. A garantia de FR-047 é a mesma — tudo corre na
    // transação de `withRequestContext`, e uma falha ao gravar a trilha reverte
    // a desativação junto.
    await tx`update app_user set status = 'desativado' where id = ${id}`;
    const sessoesRevogadas = await revokeAllForUser(tx, id);

    await recordAudit(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "user.deactivate",
        outcome: "sucesso",
        actorId: ctx.userId,
        targetType: "app_user",
        targetId: id,
        params: { user_id: id, sessions_revoked: sessoesRevogadas },
        correlationId: ctx.correlationId,
      },
    );

    return NextResponse.json(
      { id, deactivated: true, sessions_revoked: sessoesRevogadas },
      { headers: NO_STORE },
    );
  });
}
