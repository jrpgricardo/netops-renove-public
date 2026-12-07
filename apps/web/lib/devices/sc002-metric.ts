import type postgres from "postgres";
import { emitirAlerta } from "@/lib/alerting/emit.js";
import { calcularMetricaSc002 } from "@/lib/observability/metrics.js";

/**
 * T456 · Job agendado SC-002 (research D10).
 *
 * Mede se ≥95% das falhas de validação caem em categorias acionáveis de
 * FR-013. Roda no escopo RLS ativo — o agendador invoca sem par fixo, e a
 * métrica só conta quando há tentativas visíveis ao par corrente.
 */
export async function avaliarMetricaSc002(
  tx: postgres.TransactionSql,
  agora: Date = new Date(),
): Promise<void> {
  const periodo = {
    de: new Date(agora.getTime() - 30 * 86_400_000),
    ate: agora,
  };
  const metrica = await calcularMetricaSc002(tx, periodo);
  if (metrica.denominador === 0 || metrica.dentroDaMeta) return;

  const [escopo] = await tx<{ org_id: string | null; environment_id: string | null }[]>`
    select nullif(current_setting('app.current_org', true), '')::uuid as org_id,
           nullif(current_setting('app.current_env', true), '')::uuid as environment_id`;

  await emitirAlerta(tx, {
    componente: "worker",
    severidade: "atencao",
    escopo:
      escopo?.org_id && escopo.environment_id
        ? { orgId: escopo.org_id, environmentId: escopo.environment_id }
        : null,
    correlationId: `sc002-metric-${agora.toISOString().slice(0, 10)}`,
    auditPendente: false,
  });
}
