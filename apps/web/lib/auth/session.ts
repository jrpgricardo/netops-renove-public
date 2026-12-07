import type postgres from "postgres";

/**
 * T031 · Sessão do lado do servidor (FR-006, FR-007, FR-049, SR-013).
 *
 * A sessão guarda TRÊS coisas: quem é o usuário, e qual o par organização e
 * ambiente ativos. Nada mais. Perfil, estado da organização e restrição por
 * unidade são resolvidos do banco a cada requisição (FR-049) — não há estado
 * derivado aqui, e portanto não há nada a invalidar quando um perfil muda.
 *
 * Sessão no servidor, e não token autocontido, por causa de FR-007: desativar
 * um usuário precisa encerrar as sessões dele no instante, e um token
 * autocontido só permitiria isso com uma lista de bloqueio — que reintroduz
 * estado no servidor de qualquer forma, com um mecanismo a mais para manter.
 */
export const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES ?? 30);
export const ABSOLUTE_HOURS = Number(process.env.SESSION_ABSOLUTE_HOURS ?? 12);

/** Teto absoluto a partir de `created_at`. A inatividade deslizante não o reabre. */
export function sessaoPassouTetoAbsoluto(createdAt: Date, now: Date = new Date()): boolean {
  return createdAt.getTime() + ABSOLUTE_HOURS * 3_600_000 <= now.getTime();
}

export type SessionRow = {
  id: string;
  user_id: string;
  active_org_id: string | null;
  active_env_id: string | null;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
};

export type ActiveSession = {
  id: string;
  userId: string;
  /** Null quando a sessão é válida mas ainda sem par org+ambiente (D2 / B-005). */
  orgId: string | null;
  environmentId: string | null;
};

export type SessionRejection =
  | "inexistente"
  | "revogada"
  | "expirada_por_inatividade"
  | "expirada_por_duracao_maxima"
  | "usuario_desativado";

export async function createSession(
  tx: postgres.TransactionSql,
  userId: string,
  orgId: string | null,
  environmentId: string | null,
  now: Date = new Date(),
): Promise<ActiveSession> {
  if ((orgId === null) !== (environmentId === null)) {
    throw new Error("escopo de sessão incoerente: org e ambiente devem ser ambos nulos ou ambos preenchidos");
  }
  const [row] = await tx<{ id: string }[]>`
    insert into session (user_id, active_org_id, active_env_id, created_at, last_seen_at, expires_at)
    values (${userId}, ${orgId}, ${environmentId}, ${now}, ${now},
            ${new Date(now.getTime() + IDLE_MINUTES * 60_000)})
    returning id`;
  return { id: row!.id, userId, orgId, environmentId };
}

/**
 * Resolve a sessão e desliza a janela de inatividade.
 *
 * O usuário é verificado JUNTO, na mesma consulta: uma sessão de usuário
 * desativado precisa morrer na requisição seguinte à desativação, e checar
 * depois abriria a janela que FR-007 fecha.
 */
export async function resolveSession(
  tx: postgres.TransactionSql,
  sessionId: string,
  now: Date = new Date(),
): Promise<{ ok: true; session: ActiveSession } | { ok: false; reason: SessionRejection }> {
  const [row] = await tx<(SessionRow & { user_status: string })[]>`
    select s.*, u.status as user_status
    from session s join app_user u on u.id = s.user_id
    where s.id = ${sessionId}
    for update of s`;

  if (!row) return { ok: false, reason: "inexistente" };
  if (row.revoked_at) return { ok: false, reason: "revogada" };
  if (row.user_status !== "ativo") {
    await revokeSession(tx, row.id, now);
    return { ok: false, reason: "usuario_desativado" };
  }
  if (row.expires_at <= now) return { ok: false, reason: "expirada_por_inatividade" };
  if (sessaoPassouTetoAbsoluto(row.created_at, now)) {
    return { ok: false, reason: "expirada_por_duracao_maxima" };
  }

  await tx`
    update session set last_seen_at = ${now},
      expires_at = ${new Date(now.getTime() + IDLE_MINUTES * 60_000)}
    where id = ${row.id}`;

  return {
    ok: true,
    session: {
      id: row.id,
      userId: row.user_id,
      orgId: row.active_org_id,
      environmentId: row.active_env_id,
    },
  };
}

export async function revokeSession(
  tx: postgres.TransactionSql,
  sessionId: string,
  now: Date = new Date(),
): Promise<void> {
  await tx`update session set revoked_at = ${now} where id = ${sessionId} and revoked_at is null`;
}

/** FR-007: desativar um usuário encerra as sessões dele imediatamente. */
export async function revokeAllForUser(
  tx: postgres.TransactionSql,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const rows = await tx<{ id: string }[]>`
    update session set revoked_at = ${now}
    where user_id = ${userId} and revoked_at is null returning id`;
  return rows.length;
}

/**
 * SR-013: a troca de escopo emite sessão NOVA e revoga a anterior. Mutar a
 * existente deixaria, por um instante, um identificador de sessão que já valeu
 * para dois pares organização e ambiente.
 *
 * **Esta é a única descrição da regra** (T177, B-002). A rota
 * `PUT /api/session/scope` a chama; ela não recria a troca em linha. Duas
 * descrições da mesma regra divergem na primeira alteração que tocar só uma
 * delas — e foi o que aconteceu: a rota usava trinta minutos literais e ignorava
 * `SESSION_IDLE_MINUTES`, que `createSession` respeita.
 *
 * `current.orgId` e `current.environmentId` não são lidos: a revogação é por
 * identificador. O par de ORIGEM interessa à trilha, não a esta função.
 */
export async function switchScope(
  tx: postgres.TransactionSql,
  current: ActiveSession,
  orgId: string,
  environmentId: string,
  now: Date = new Date(),
): Promise<ActiveSession> {
  await revokeSession(tx, current.id, now);
  return createSession(tx, current.userId, orgId, environmentId, now);
}
