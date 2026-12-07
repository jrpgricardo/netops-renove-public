import type postgres from "postgres";

/**
 * T013 · Contexto de escopo (FR-004, SR-001).
 *
 * Fixa `app.current_org` e `app.current_env` na transação, que é o que as
 * políticas de RLS exigem. As duas juntas, sempre: a política usa AND estrito,
 * e fixar uma só resulta em conjunto vazio — modo de falha pior que nenhuma,
 * porque parece funcionar até não funcionar.
 *
 * Toda leitura e toda escrita do domínio passam por aqui. Não existe caminho
 * que alcance o banco sem escopo.
 */
export type Scope = { orgId: string; environmentId: string };

export class ScopeMissingError extends Error {
  constructor(what: string) {
    super(`escopo ausente: ${what} (FR-004)`);
    this.name = "ScopeMissingError";
  }
}

export async function withScope<T>(
  sql: postgres.Sql,
  scope: Scope,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  if (!scope.orgId) throw new ScopeMissingError("orgId");
  if (!scope.environmentId) throw new ScopeMissingError("environmentId");

  return sql.begin(async (tx) => {
    // set_local: vale só nesta transação. Uma conexão do pool devolvida com
    // escopo residual serviria a requisição seguinte com o escopo errado.
    await tx`select set_config('app.current_org', ${scope.orgId}, true)`;
    await tx`select set_config('app.current_env', ${scope.environmentId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}
