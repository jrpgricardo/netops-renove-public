import { hash, verify } from "@node-rs/argon2";
import type postgres from "postgres";

/**
 * T030 · Autenticação (FR-005, SR-010, SR-012).
 *
 * Argon2id com os parâmetros abaixo. Bloqueio progressivo após tentativas
 * falhas consecutivas.
 *
 * A regra que governa tudo aqui: NENHUM caminho revela se um identificador
 * existe. Mesma mensagem, mesma forma de falha, e — o detalhe que costuma
 * escapar — o mesmo custo de tempo. Sem a verificação contra um hash-isca,
 * um login inexistente responderia em microssegundos e um existente em
 * centenas de milissegundos, e o relógio entregaria a resposta que a mensagem
 * esconde (SR-010).
 */
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

/** Hash de descarte, para gastar o mesmo tempo quando o usuário não existe. */
const DECOY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Zt5oQ0vJ8DhxvC5N3B0kZ0M0z1Q1pQq3xL8pQqZ3xL8";

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_FAILED_ATTEMPTS = 5;
/** FR-005: espera de 1, 2, 4 e 8 minutos, com teto de 15. */
const BACKOFF_MINUTES = [1, 2, 4, 8, 15] as const;

export class WeakPasswordError extends Error {
  constructor() {
    super(`o segredo precisa de ao menos ${MIN_PASSWORD_LENGTH} caracteres`);
    this.name = "WeakPasswordError";
  }
}

export async function hashPassword(plain: string): Promise<string> {
  if (plain.length < MIN_PASSWORD_LENGTH) throw new WeakPasswordError();
  return hash(plain, ARGON);
}

export function backoffMinutes(failedAttempts: number): number {
  if (failedAttempts < MAX_FAILED_ATTEMPTS) return 0;
  const idx = Math.min(failedAttempts - MAX_FAILED_ATTEMPTS, BACKOFF_MINUTES.length - 1);
  return BACKOFF_MINUTES[idx]!;
}

/**
 * Desfecho da autenticação.
 *
 * `credenciais_invalidas` cobre identificador inexistente, segredo incorreto e
 * usuário desativado — deliberadamente indistinguíveis para quem chama.
 */
/**
 * `auditSubject` existe para UM uso: dar à trilha o ator de uma tentativa
 * falha quando o identificador corresponde a alguém real (FR-012). Ele NUNCA
 * entra em resposta HTTP — a recusa continua idêntica para login inexistente,
 * segredo errado e conta desativada (SR-010), e o teste de indistinguibilidade
 * em `auth-routes.spec.ts` falha se isso mudar.
 */
export type AuthResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "credenciais_invalidas"; auditSubject?: string | undefined }
  | { ok: false; reason: "bloqueio_temporario"; retryAfterMinutes: number; auditSubject: string };

type UserRow = {
  id: string;
  password_hash: string;
  status: string;
  failed_attempts: number;
  locked_until: Date | null;
};

export async function authenticate(
  tx: postgres.TransactionSql,
  login: string,
  password: string,
  now: Date = new Date(),
): Promise<AuthResult> {
  const [user] = await tx<UserRow[]>`
    select id, password_hash, status, failed_attempts, locked_until
    from app_user where login = ${login.trim().toLowerCase()} for update`;

  if (user?.locked_until && user.locked_until > now) {
    const mins = Math.ceil((user.locked_until.getTime() - now.getTime()) / 60_000);
    return {
      ok: false,
      reason: "bloqueio_temporario",
      retryAfterMinutes: mins,
      auditSubject: user.id,
    };
  }

  // Verifica sempre — contra o hash real ou contra a isca. O tempo gasto é o
  // mesmo nos dois casos, e é isso que impede a enumeração por relógio.
  const stored = user?.password_hash ?? DECOY_HASH;
  let matches = false;
  try {
    matches = await verify(stored, password);
  } catch {
    matches = false;
  }

  if (!user || user.status !== "ativo" || !matches) {
    if (user) {
      const attempts = user.failed_attempts + 1;
      const wait = backoffMinutes(attempts);
      await tx`
        update app_user set failed_attempts = ${attempts},
          locked_until = ${wait > 0 ? new Date(now.getTime() + wait * 60_000) : null}
        where id = ${user.id}`;
    }
    return { ok: false, reason: "credenciais_invalidas", auditSubject: user?.id };
  }

  await tx`update app_user set failed_attempts = 0, locked_until = null where id = ${user.id}`;
  return { ok: true, userId: user.id };
}
