import type postgres from "postgres";

/**
 * Parte de T036 · FR-011. Remoção, rebaixamento e desativação passam todos por
 * aqui — três ações com a mesma condição circulando por um módulo único.
 */
export type AdminChange =
  | { kind: "remover"; userId: string; environmentId: string }
  | { kind: "rebaixar"; userId: string; environmentId: string; novoPapel: string }
  | { kind: "desativar"; userId: string };

/** Recusada a quem chamou; a mensagem não revela quantos admin existem. */
export class LastAdminError extends Error {
  constructor() {
    super("operação recusada (FR-011): deixaria este par sem Administrador da Plataforma");
    this.name = "LastAdminError";
  }
}

/**
 * Verifica se a mudança deixaria a organização sem NENHUM Administrador da
 * Plataforma em nenhum ambiente (FR-011). Desativar alcança todos os pares do
 * usuário; remover e rebaixar, apenas o par indicado.
 */
export async function assertNotLastAdmin(
  tx: postgres.TransactionSql,
  orgId: string,
  change: AdminChange,
): Promise<void> {
  if (change.kind === "desativar") {
    // A desativação alcança TODOS os pares do usuário, então a checagem
    // precisa alcançar também. `user_membership` está sob RLS pelo par ATIVO
    // e mostraria apenas um — a varredura ficaria cega para os demais, e
    // desativar alguém poderia deixar outro ambiente sem administrador sem
    // que nada recusasse. `admin_scan` responde a pergunta inteira num ponto
    // único e auditável (ver 0008_admin_scan.sql).
    const pares = await tx<{ environment_id: string; other_admins: number }[]>`
      select environment_id, other_admins from admin_scan(${orgId}, ${change.userId})`;
    if (pares.some((p) => p.other_admins === 0)) throw new LastAdminError();
    return;
  }

  // Remover ou rebaixar age sobre UM par, que é o par ativo — a RLS aqui
  // coincide com o alcance da operação, e a consulta direta basta.
  const [restam] = await tx<{ n: number }[]>`
    select count(*)::int as n from user_membership
     where org_id = ${orgId}
       and environment_id = ${change.environmentId}
       and role = 'admin_plataforma'
       and user_id <> ${change.userId}`;
  if ((restam?.n ?? 0) === 0) throw new LastAdminError();
}
