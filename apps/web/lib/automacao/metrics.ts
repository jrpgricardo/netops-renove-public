/** Métricas de planos governados (Corte A) — contagens por status no par ativo. */
import type postgres from "postgres";
import type { PlanStatus } from "../automacao/types.js";

export type MetricaDeAutomacao = {
  status: PlanStatus;
  total: number;
};

export async function metricasDeAutomacao(
  tx: postgres.TransactionSql,
): Promise<MetricaDeAutomacao[]> {
  const linhas = await tx<{ status: PlanStatus; total: number }[]>`
    select status, count(*)::int as total
      from automation_plan
     group by status
     order by status`;
  return linhas.map((l) => ({ status: l.status, total: l.total }));
}
