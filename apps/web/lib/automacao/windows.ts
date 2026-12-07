import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";

export type ChangeWindow = {
  id: string;
  starts_at: Date;
  ends_at: Date;
  justification: string;
  risk_scope: string[];
  rollback_plan_ref: string | null;
  created_by: string;
  created_at: Date;
};

type Row = ChangeWindow;

export async function listWindows(
  tx: postgres.TransactionSql,
): Promise<{ items: ChangeWindow[] }> {
  const items = await tx<Row[]>`
    select id, starts_at, ends_at, justification, risk_scope,
           rollback_plan_ref, created_by, created_at
      from automation_change_window
     order by starts_at desc
     limit 100`;
  return { items };
}

export async function createWindow(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: {
    starts_at: Date;
    ends_at: Date;
    justification: string;
    risk_scope?: string[];
    rollback_plan_ref?: string | null;
  },
  correlationId: string,
): Promise<ChangeWindow> {
  const justification = input.justification.trim();
  if (justification.length < 5) {
    throw new DomainError(422, "requisicao_malformada");
  }
  if (!(input.ends_at > input.starts_at)) {
    throw new DomainError(422, "requisicao_malformada");
  }

  const [row] = await tx<Row[]>`
    insert into automation_change_window
      (org_id, environment_id, starts_at, ends_at, justification,
       risk_scope, rollback_plan_ref, created_by)
    values
      (${escopo.orgId}, ${escopo.environmentId},
       ${input.starts_at}, ${input.ends_at}, ${justification},
       ${input.risk_scope ?? []}, ${input.rollback_plan_ref ?? null}, ${actorId})
    returning id, starts_at, ends_at, justification, risk_scope,
              rollback_plan_ref, created_by, created_at`;
  if (!row) throw new Error("janela não persistida");

  await recordAudit(tx, escopo, {
    action: "automation.window.created",
    outcome: "sucesso",
    actorId,
    targetType: "automation_change_window",
    targetId: row.id,
    params: {
      window_id: row.id,
      starts_at: row.starts_at.toISOString(),
      ends_at: row.ends_at.toISOString(),
      reason: justification.slice(0, 200),
    },
    correlationId,
  });

  return row;
}

/** Janela cobrindo `agora` (escrita). Sem match → fora_da_janela. */
export async function findActiveWindow(
  tx: postgres.TransactionSql,
  windowId: string | null,
  agora: Date = new Date(),
): Promise<ChangeWindow | null> {
  if (windowId) {
    const [row] = await tx<Row[]>`
      select id, starts_at, ends_at, justification, risk_scope,
             rollback_plan_ref, created_by, created_at
        from automation_change_window
       where id = ${windowId}
         and starts_at <= ${agora}
         and ends_at > ${agora}`;
    return row ?? null;
  }
  const [row] = await tx<Row[]>`
    select id, starts_at, ends_at, justification, risk_scope,
           rollback_plan_ref, created_by, created_at
      from automation_change_window
     where starts_at <= ${agora}
       and ends_at > ${agora}
     order by starts_at desc
     limit 1`;
  return row ?? null;
}
