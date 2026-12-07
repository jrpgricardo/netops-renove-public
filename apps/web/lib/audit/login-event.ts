import type postgres from "postgres";
import { recordAudit, recordSystemAudit } from "./writer.js";
import type { AuthResult } from "../auth/authenticate.js";

/**
 * Registro de `auth.login` (FR-012, B-003).
 *
 * Com organização verificável (par ativo em `user_scopes`): trilha do tenant.
 * Sem organização verificável — identificador inexistente, usuário sem escopo,
 * ou ausência de `auditSubject` — escopo de sistema via `recordSystemAudit`
 * (`org_id`/`environment_id` nulos). Nenhum perfil de tenant enxerga esses
 * eventos pela RLS; retenção padrão de sistema (90 dias no writer).
 *
 * Sobre tempo de resposta: a diferença entre gravar ou não fica abaixo da
 * variância do Argon2id (sempre executado), então não reabre enumeração.
 */
export async function recordLoginAttempt(
  tx: postgres.TransactionSql,
  result: AuthResult,
  loginAttempted: string,
  correlationId: string,
): Promise<void> {
  // Bloqueio temporário não é uma nova tentativa: o segredo nem chegou a ser
  // verificado, e registrar aqui inflaria a trilha a cada repetição.
  if (!result.ok && result.reason === "bloqueio_temporario") return;

  const subjectId = result.ok ? result.userId : result.auditSubject;
  const outcome: "sucesso" | "falha" = result.ok ? "sucesso" : "falha";

  const eventoBase = {
    action: "auth.login" as const,
    outcome,
    actorId: subjectId ?? null,
    targetType: "app_user",
    targetId: subjectId ?? null,
    params: { login_attempted: loginAttempted },
    correlationId,
  };

  if (!subjectId) {
    await recordSystemAudit(tx, eventoBase);
    return;
  }

  const [escopo] = await tx<{ org_id: string; environment_id: string }[]>`
    select org_id, environment_id from user_scopes(${subjectId}) limit 1`;
  if (!escopo) {
    await recordSystemAudit(tx, eventoBase);
    return;
  }

  await tx`select set_config('app.current_org', ${escopo.org_id}, true)`;
  await tx`select set_config('app.current_env', ${escopo.environment_id}, true)`;

  await recordAudit(
    tx,
    { orgId: escopo.org_id, environmentId: escopo.environment_id },
    eventoBase,
  );
}
