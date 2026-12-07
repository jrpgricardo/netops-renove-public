import type postgres from "postgres";
import { recordAudit } from "../audit/writer.js";
import { uuidV7 } from "../audit/uuid7.js";
import type { Scope } from "../scope/context.js";

type ExpiredRow = {
  plan_id: string;
  org_id: string;
  environment_id: string;
  expires_at: Date;
};

/**
 * Expira planos em `aguardando_aprovacao` com `expires_at <= now()` (D-5-03).
 *
 * Escopo explícito: usada quando a transação já está no par org+ambiente.
 * O job do agendador usa `expireAllPendingPlans`.
 */
export async function expirePendingPlans(
  tx: postgres.TransactionSql,
  scope: Scope,
  actorId: string | null,
  correlationId: string,
): Promise<number> {
  const rows = await tx<{ id: string; expires_at: Date }[]>`
    select id, expires_at
      from automation_plan
     where status = 'aguardando_aprovacao'
       and expires_at <= now()
     for update`;
  for (const row of rows) {
    await tx`
      update automation_plan
         set status = 'expirado', updated_at = now()
       where id = ${row.id} and status = 'aguardando_aprovacao'`;
    await recordAudit(tx, scope, {
      action: "automation.plan.expired",
      outcome: "sucesso",
      actorId,
      targetType: "automation_plan",
      targetId: row.id,
      params: { plan_id: row.id, expires_at: row.expires_at.toISOString() },
      correlationId,
    });
  }
  return rows.length;
}

/**
 * Varre todos os pares via função SECURITY DEFINER e audita no escopo de cada plano.
 */
export async function expireAllPendingPlans(
  tx: postgres.TransactionSql,
  correlationId: string = uuidV7(),
): Promise<number> {
  const rows = await tx<ExpiredRow[]>`select * from expire_automation_plans_due()`;
  for (const row of rows) {
    await tx`select set_config('app.current_org', ${row.org_id}, true),
                    set_config('app.current_env', ${row.environment_id}, true)`;
    await recordAudit(
      tx,
      { orgId: row.org_id, environmentId: row.environment_id },
      {
        action: "automation.plan.expired",
        outcome: "sucesso",
        actorId: null,
        targetType: "automation_plan",
        targetId: row.plan_id,
        params: { plan_id: row.plan_id, expires_at: row.expires_at.toISOString() },
        correlationId,
      },
    );
  }
  return rows.length;
}
