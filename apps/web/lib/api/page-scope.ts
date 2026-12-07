import { cookies } from "next/headers";
import type postgres from "postgres";
import { sql } from "../db/client.js";
import { SESSION_COOKIE } from "./session.js";
import { resolveSession } from "../auth/session.js";
import { resolvePrincipal, type Principal } from "../rbac/principal.js";

/**
 * Leitura com escopo para Server Components (Princípio II, FR-049).
 *
 * As telas administrativas passam pelo mesmo caminho das rotas: sessão
 * revalidada, escopo fixado na transação, perfil lido do banco. Sem isso a
 * página consultaria fora de escopo e a RLS devolveria lista VAZIA — uma tela
 * que parece funcionar e nunca mostra nada é pior que uma que recusa.
 */
export type PageScope = {
  ok: true;
  orgId: string;
  environmentId: string;
  principal: Extract<Principal, { ok: true }>;
};

export type PageDenied = { ok: false; reason: "sem_sessao" | "sem_acesso" | "sem_escopo" };

export async function withPageScope<T>(
  fn: (tx: postgres.TransactionSql, scope: PageScope) => Promise<T>,
): Promise<{ ok: true; data: T } | PageDenied> {
  const jar = await cookies();
  const sessionId = jar.get(SESSION_COOKIE)?.value ?? "";
  if (!sessionId) return { ok: false, reason: "sem_sessao" };

  return sql.begin(async (tx) => {
    const sess = await resolveSession(tx, sessionId);
    if (!sess.ok) return { ok: false, reason: "sem_sessao" } as const;

    const { userId, orgId, environmentId } = sess.session;
    if (!orgId || !environmentId) return { ok: false, reason: "sem_escopo" } as const;

    await tx`select set_config('app.current_org', ${orgId}, true)`;
    await tx`select set_config('app.current_env', ${environmentId}, true)`;

    const principal = await resolvePrincipal(tx, userId, orgId, environmentId);
    if (!principal.ok) return { ok: false, reason: "sem_acesso" } as const;

    return { ok: true, data: await fn(tx, { ok: true, orgId, environmentId, principal }) };
  });
}
