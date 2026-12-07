import type postgres from "postgres";
import { recordSystemAudit } from "../audit/writer.js";
import { uuidV7 } from "../audit/uuid7.js";

/**
 * Rotina agendada `retention_purge` (0076).
 *
 * O descarte da trilha (`discard_expired.sql`) e o purge por tipo
 * (`purge_by_kind.sql`) continuam sob o papel dono. Esta rotina chama a
 * função `purge_batfish_config_texts_due()` (SECURITY DEFINER) para limpar
 * configs efêmeras de Batfish sem BYPASSRLS no papel da app.
 */
export async function executarRetentionPurge(tx: postgres.TransactionSql): Promise<void> {
  const [row] = await tx<{ n: number }[]>`
    select purge_batfish_config_texts_due()::int as n`;
  const total = row?.n ?? 0;
  // Zero linhas: não gravar — evita log de cron (mesmo critério do discard_expired.sql).
  if (total === 0) return;

  await recordSystemAudit(tx, {
    action: "retention.purge",
    outcome: "sucesso",
    actorId: null,
    targetType: "batfish_snapshot",
    targetId: null,
    params: {
      scope_kind: "batfish_config_texts",
      row_count: total,
      reason: "retention_purge_agendado",
    },
    correlationId: uuidV7(),
  });
}
