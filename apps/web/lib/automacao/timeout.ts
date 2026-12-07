import type postgres from "postgres";
import { recordAudit } from "../audit/writer.js";
import { uuidV7 } from "../audit/uuid7.js";

type TimedOutRow = {
  execution_id: string;
  plan_id: string;
  org_id: string;
  environment_id: string;
  old_status: string;
  new_status: string;
  awx_job_id: string | null;
  compensates_execution_id: string | null;
  timeout_at: Date;
};

function acaoAuditoria(newStatus: string): string {
  return newStatus === "rollback_falhou"
    ? "automation.rollback.completed"
    : "automation.execution.completed";
}

/**
 * Varre execuções não-terminais com `timeout_at <= now()` via função SECURITY
 * DEFINER (0042 · D-5-B-08) e audita cada transição no escopo do par.
 *
 * Timeout de 30 min é definido na inserção (`timeout_at = now() + 30 min`);
 * este job só aplica a transição e a trilha — espelha `expireAllPendingPlans`.
 */
export async function timeoutAllPendingExecutions(
  tx: postgres.TransactionSql,
  correlationId: string = uuidV7(),
): Promise<number> {
  const rows = await tx<TimedOutRow[]>`select * from timeout_automation_executions_due()`;
  for (const row of rows) {
    await tx`select set_config('app.current_org', ${row.org_id}, true),
                    set_config('app.current_env', ${row.environment_id}, true)`;

    const params: Record<string, string | null> = {
      execution_id: row.execution_id,
      plan_id: row.plan_id,
      status: row.new_status,
      reason: "timeout",
      correlation_id: correlationId,
    };
    if (row.awx_job_id) params.awx_job_id = row.awx_job_id;
    if (row.compensates_execution_id) {
      params.compensates_execution_id = row.compensates_execution_id;
    }

    await recordAudit(
      tx,
      { orgId: row.org_id, environmentId: row.environment_id },
      {
        action: acaoAuditoria(row.new_status),
        outcome: "falha",
        actorId: null,
        targetType: "automation_execution",
        targetId: row.execution_id,
        params,
        correlationId,
      },
    );

    // A compensação nasce com timeout_at antes da ida ser renovada. O vencimento
    // dela não entra na 0042 como par: a ida continua rollback_pendente, o
    // cancelamento responde 409 e não há outro rollback. Fecha a ida aqui.
    if (row.new_status === "rollback_falhou" && row.compensates_execution_id) {
      const fechadas = await tx<{ id: string }[]>`
        update automation_execution
           set status = 'rollback_falhou',
               finished_at = now(),
               updated_at = now()
         where id = ${row.compensates_execution_id}
           and status = 'rollback_pendente'
        returning id`;
      if (fechadas.length > 0) {
        await recordAudit(
          tx,
          { orgId: row.org_id, environmentId: row.environment_id },
          {
            action: "automation.rollback.completed",
            outcome: "falha",
            actorId: null,
            targetType: "automation_execution",
            targetId: row.compensates_execution_id,
            params: {
              execution_id: row.compensates_execution_id,
              plan_id: row.plan_id,
              status: "rollback_falhou",
              reason: "timeout",
              correlation_id: correlationId,
            },
            correlationId,
          },
        );
      }
    }
  }
  return rows.length;
}
