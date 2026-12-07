import type postgres from "postgres";

/**
 * T039 · Arquivamento com dependente (FR-050, SC-021).
 *
 * Recusa em vez de cascatear. Cascatear transformaria uma operação
 * administrativa corriqueira em destruição de credencial — irreversível e
 * provavelmente não é o que quem clicou esperava. Deixar órfã criaria um estado
 * que alguém precisa lembrar de limpar. Forçar a decisão explícita é o caminho
 * que não inventa consequência.
 */
export class BlockedByDependencyError extends Error {
  constructor(public readonly blockers: readonly string[]) {
    super(`operação bloqueada — resolva ${blockers.length} dependência(s): ` + blockers.join("; "));
    this.name = "BlockedByDependencyError";
  }
}

const frases = {
  credencialAmbiente: (a: string) => `credencial ativa '${a}' ainda vinculada a este ambiente`,
  responsavelCredencial: (a: string) => `usuário ainda responsável pela credencial ativa '${a}'`,
} as const;

export async function guardEnvironmentArchive(
  tx: postgres.TransactionSql,
  environmentId: string,
): Promise<void> {
  const rows = await tx<{ alias: string }[]>`
    select alias from credential
     where environment_id = ${environmentId} and status = 'ativa'`;
  if (rows.length > 0) {
    throw new BlockedByDependencyError(rows.map((r) => frases.credencialAmbiente(r.alias)));
  }
}

export async function guardUserDeactivate(
  tx: postgres.TransactionSql,
  userId: string,
): Promise<void> {
  const rows = await tx<{ alias: string }[]>`
    select c.alias from credential c
     where c.owner_user_id = ${userId} and c.status = 'ativa'`;
  if (rows.length > 0) {
    throw new BlockedByDependencyError(rows.map((r) => frases.responsavelCredencial(r.alias)));
  }
}
