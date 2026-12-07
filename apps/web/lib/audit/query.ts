import { z } from "zod";
import type postgres from "postgres";

/**
 * Filtros de consulta e exportação da trilha (FR-015).
 *
 * O escopo NÃO é parâmetro: organização e ambiente vêm da sessão e são
 * aplicados pela RLS. Um filtro de ambiente aqui só pode ESTREITAR o que a
 * política já permite — nunca alargar. Por isso não existe campo `org_id`.
 */
export const auditFilter = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  actorId: z.string().uuid().optional(),
  action: z.string().min(1).max(64).optional(),
  /** Filtro por dispositivo: `target_id` ou `params_masked.device_id`. */
  deviceId: z.string().uuid().optional(),
  /** Filtro por site em `params_masked.site` (texto exacto). */
  site: z.string().min(1).max(200).optional(),
  limit: z.number().int().positive().max(500).default(100),
});
export type AuditFilter = z.infer<typeof auditFilter>;

export type AuditRow = {
  id: string;
  occurred_at: Date;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  outcome: string;
  params_masked: Record<string, unknown>;
  correlation_id: string;
};

/**
 * Lê a trilha do escopo ativo. `params_masked` já foi reduzido pela lista de
 * permissão na gravação — não há segunda chance de vazar aqui, porque o campo
 * não declarado nunca chegou ao banco (FR-013).
 */
export async function queryAudit(
  tx: postgres.TransactionSql,
  f: AuditFilter,
): Promise<AuditRow[]> {
  const deviceId = f.deviceId ?? null;
  const site = f.site ?? null;
  return tx<AuditRow[]>`
    select id::text, occurred_at, actor_id, action, target_type, target_id,
           outcome, params_masked, correlation_id
      from audit_log
     where (${f.from ?? null}::timestamptz is null or occurred_at >= ${f.from ?? null})
       and (${f.to ?? null}::timestamptz is null   or occurred_at <= ${f.to ?? null})
       and (${f.actorId ?? null}::uuid is null     or actor_id = ${f.actorId ?? null})
       and (${f.action ?? null}::text is null      or action = ${f.action ?? null})
       and (
         ${deviceId}::uuid is null
         or target_id = ${deviceId}
         or params_masked->>'device_id' = ${deviceId}::text
       )
       and (
         ${site}::text is null
         or params_masked->>'site' = ${site}
       )
     order by occurred_at desc, id desc
     limit ${f.limit}`;
}

/**
 * Serializa para CSV. Campos com vírgula, aspas ou quebra de linha são
 * escapados; um valor não escapado deslocaria colunas e poderia fazer um
 * registro parecer outro na planilha de quem audita.
 */
export function toCsv(rows: readonly AuditRow[]): string {
  const cabecalho = [
    "occurred_at",
    "action",
    "outcome",
    "actor_id",
    "target_type",
    "target_id",
    "correlation_id",
    "params_masked",
  ];
  const escape = (v: unknown): string => {
    let s: string;
    if (v === null || v === undefined) s = "";
    else if (typeof v === "object") s = JSON.stringify(v);
    else if (typeof v === "string") s = v;
    else s = JSON.stringify(v) ?? "";
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linhas = rows.map((r) =>
    [
      r.occurred_at.toISOString(),
      r.action,
      r.outcome,
      r.actor_id,
      r.target_type,
      r.target_id,
      r.correlation_id,
      r.params_masked,
    ]
      .map(escape)
      .join(","),
  );
  return [cabecalho.join(","), ...linhas].join("\n") + "\n";
}
