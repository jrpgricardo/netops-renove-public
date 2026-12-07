import type postgres from "postgres";
import { redact } from "./redact.js";
import type { Scope } from "../scope/context.js";

/**
 * T015 · Escrita TRANSACIONAL da trilha (FR-012, FR-013, FR-047).
 *
 * A garantia central do Incremento 1A.1, e a razão de ela existir:
 *
 *   O registro é gravado na MESMA transação da operação que descreve. Se a
 *   gravação falhar, a transação inteira aborta e a operação é revertida.
 *
 * Isto é falha fechada obtida SEM infraestrutura — é propriedade do banco, não
 * componente. Não existe caminho em que uma operação crítica tenha sucesso e o
 * registro dela não exista, porque não há dois caminhos: há um só.
 *
 * A consequência é deliberada: a escrita da trilha entra no caminho crítico de
 * toda operação registrável. FR-048 fixa o custo aceitável em p95 ≤ 500 ms, e
 * excedê-lo abre ADR de otimização — NUNCA autoriza tornar isto assíncrono.
 * Auditoria de melhor esforço é pior que nenhuma: induz confiança que não se
 * sustenta.
 */
export type AuditOutcome = "permitido" | "negado" | "sucesso" | "falha";

export type AuditEvent = {
  action: string;
  outcome: AuditOutcome;
  actorId: string | null;
  targetType?: string | null;
  targetId?: string | null;
  params?: Record<string, unknown>;
  correlationId: string;
};

/**
 * Grava o evento DENTRO da transação recebida. Recebe `tx`, e não um pool, de
 * propósito: aceitar uma conexão qualquer permitiria escrever a trilha fora da
 * transação da operação, que é exatamente o que FR-047 proíbe.
 */
export async function recordAudit(
  tx: postgres.TransactionSql,
  scope: Scope,
  event: AuditEvent,
): Promise<void> {
  const masked = redact(event.action, event.params ?? {});

  const [policy] = await tx<{ retention_days: number }[]>`
    select coalesce(
      -- scope_kind explícito desde 0012: a chave passou a ser o PAR, e sem o
      -- filtro esta subconsulta poderia devolver mais de uma linha e abortar
      -- a escrita da trilha. A retenção da TRILHA usa a política da trilha.
      (select retention_days from retention_policy
        where org_id = ${scope.orgId} and scope_kind = 'audit_event'),
      (select retention_days from organization where id = ${scope.orgId}),
      90
    ) as retention_days
  `;
  const days = policy?.retention_days ?? 90;

  await tx`
    insert into audit_log
      (org_id, environment_id, actor_id, action, target_type, target_id,
       outcome, params_masked, correlation_id, retention_until)
    values
      (${scope.orgId}, ${scope.environmentId}, ${event.actorId},
       ${event.action}, ${event.targetType ?? null}, ${event.targetId ?? null},
       ${event.outcome}, ${tx.json(masked)}, ${event.correlationId},
       now() + make_interval(days => ${days}))
  `;
}

/**
 * Registro em ESCOPO DE SISTEMA — `org_id` e `environment_id` nulos.
 *
 * Nulo aqui significa **sistema**, e não "escopo desconhecido". A diferença
 * precisa ser legível para quem consulta: um evento de sistema é da instalação,
 * e um evento sem escopo conhecido não deveria existir.
 *
 * Usado por eventos que não pertencem a tenant nenhum: recusa de identidade de
 * serviço, conflito de integridade na ingestão, ato administrativo. A retenção
 * é a padrão, porque não há organização de quem herdar política.
 *
 * A lista de permissão por ação continua valendo — é a mesma `redact`, e ação
 * não declarada é recusada aqui como em qualquer outro caminho.
 */
export async function recordSystemAudit(
  tx: postgres.TransactionSql,
  event: AuditEvent,
): Promise<void> {
  const masked = redact(event.action, event.params ?? {});

  await tx`
    insert into audit_log
      (org_id, environment_id, actor_id, action, target_type, target_id,
       outcome, params_masked, correlation_id, retention_until)
    values
      (null, null, ${event.actorId},
       ${event.action}, ${event.targetType ?? null}, ${event.targetId ?? null},
       ${event.outcome}, ${tx.json(masked)}, ${event.correlationId},
       now() + interval '90 days')
  `;
}

/**
 * Executa uma operação e seu registro na MESMA transação.
 *
 * Este é o único jeito de escrever uma operação registrável na aplicação. Se a
 * auditoria falhar — trigger de bloqueio, disco cheio, privilégio revogado — o
 * `sql.begin` aborta e a operação não aconteceu.
 */
export async function auditedOperation<T>(
  tx: postgres.TransactionSql,
  scope: Scope,
  event: Omit<AuditEvent, "outcome"> & { outcome?: AuditOutcome },
  operation: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  const result = await operation(tx);
  await recordAudit(tx, scope, { ...event, outcome: event.outcome ?? "sucesso" });
  return result;
}
