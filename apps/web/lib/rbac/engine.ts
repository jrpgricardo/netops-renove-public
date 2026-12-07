import { MATRIX, type Action, type Role } from "@netops/contracts";

/**
 * T014 · Motor de RBAC (FR-009, FR-010, SR-003).
 *
 * Deriva da matriz publicada em packages/contracts, que por sua vez é a fonte
 * única declarada em contracts/rbac-matrix.md. Alterar permissão sem alterar a
 * matriz é a divergência que o teste de T022 existe para pegar.
 *
 * NEGADO POR PADRÃO: ação ausente da matriz é negada para todos os perfis. Não
 * há caso `default: allow` neste arquivo, e não deve haver.
 */
export type Decision =
  | { allowed: true }
  | { allowed: false; reason: "acao_desconhecida" | "perfil_sem_permissao" | "fora_da_unidade" };

export type Principal = {
  role: Role;
  /** FR-049: resolvido do banco a cada requisição, nunca copiado para a sessão. */
  unitRestriction: readonly string[];
};

export function decide(
  principal: Principal,
  action: string,
  target?: { operationalUnitId?: string | null },
): Decision {
  const allowedRoles = (MATRIX as Record<string, ReadonlySet<Role>>)[action];

  // Ação que ninguém declarou é negada — inclusive as que ainda não existem.
  if (!allowedRoles) return { allowed: false, reason: "acao_desconhecida" };
  if (!allowedRoles.has(principal.role)) return { allowed: false, reason: "perfil_sem_permissao" };

  // FR-004: a restrição por unidade filtra EM ADIÇÃO ao escopo, nunca em
  // substituição. Lista vazia significa sem restrição, não sem acesso.
  if (principal.unitRestriction.length > 0) {
    const unit = target?.operationalUnitId;
    if (unit && !principal.unitRestriction.includes(unit)) {
      return { allowed: false, reason: "fora_da_unidade" };
    }
  }
  return { allowed: true };
}

export function isKnownAction(action: string): action is Action {
  return action in MATRIX;
}
