import type postgres from "postgres";
import type { Role } from "@netops/contracts";

/**
 * T038 · Perfil efetivo por requisição (FR-049).
 *
 * A sessão guarda apenas identidade e escopo ativo. Tudo o que decide uma
 * autorização — perfil, estado da organização, restrição por unidade — é lido
 * do banco AQUI, a cada chamada.
 *
 * Consequência: alterar perfil, suspender organização ou arquivar unidade vale
 * a partir da requisição seguinte, sem revogar sessão nem invalidar cache
 * nenhum — não existe estado derivado para invalidar.
 */
export type Principal =
  | { ok: true; userId: string; role: Role; orgStatus: string; unitRestriction: readonly string[] }
  | { ok: false; reason: "sem_acesso_ao_par" | "org_suspensa" };

export async function resolvePrincipal(
  tx: postgres.TransactionSql,
  userId: string,
  orgId: string,
  environmentId: string,
): Promise<Principal> {
  const [row] = await tx<{
    role: Role;
    org_status: string;
    unit_restriction: string[];
    user_status: string;
  }[]>`
    select m.role,
           o.status   as org_status,
           m.unit_restriction,
           u.status   as user_status
      from user_membership m
      join organization o on o.id = m.org_id
      join app_user u on u.id = m.user_id
     where m.user_id = ${userId}
       and m.org_id = ${orgId}
       and m.environment_id = ${environmentId}`;

  if (!row) return { ok: false, reason: "sem_acesso_ao_par" };
  if (row.user_status !== "ativo") return { ok: false, reason: "sem_acesso_ao_par" };
  if (row.org_status !== "ativa") return { ok: false, reason: "org_suspensa" };

  return {
    ok: true,
    userId,
    role: row.role,
    orgStatus: row.org_status,
    unitRestriction: row.unit_restriction ?? [],
  };
}
