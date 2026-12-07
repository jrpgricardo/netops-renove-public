import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { listarExecucoesSync } from "@/lib/sync/types.js";
import { metricasDeReconciliacao } from "@/lib/observability/metrics.js";

/**
 * T536/T535 · Histórico paginado de sync e métricas de reconciliação.
 */
describe("histórico e métricas de reconciliação", () => {
  let h: Harness;
  let orgA: string;
  let envA: string;
  let conectorA: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const criar = async (nome: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${`hist@${nome}.test`}, 'h') returning id`;
      const [c] = await h.admin<{ id: string }[]>`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
        values (${o!.id}, ${e!.id}, 'cred', 'api_token', 'kv/test', ${u!.id}, 1) returning id`;
      const [k] = await h.admin<{ id: string }[]>`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${o!.id}, ${e!.id}, 'nautobot', ${`https://nb.${nome}.test`}, ${c!.id}) returning id`;
      return { org: o!.id, env: e!.id, conector: k!.id };
    };

    const a = await criar("hista");
    orgA = a.org;
    envA = a.env;
    conectorA = a.conector;
    await criar("histb");

    for (let i = 0; i < 3; i++) {
      await h.admin`
        insert into sync_run (org_id, environment_id, connector_id, status, correlation_id,
                              imported_count, linked_count, conflict_count, candidate_count)
        values (${orgA}, ${envA}, ${conectorA}, 'succeeded', ${`hist-a-${i}`},
                ${i + 1}, 0, 0, 0)`;
    }
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("filtra execuções por conector com paginação", async () => {
    const pagina = await comEscopo(orgA, envA, (tx) =>
      listarExecucoesSync(tx, { connectorId: conectorA, limite: 2, offset: 0 }),
    );
    expect(pagina.total).toBe(3);
    expect(pagina.items).toHaveLength(2);
    expect(pagina.limit).toBe(2);
    expect(pagina.items.every((e) => e.connectorId === conectorA)).toBe(true);

    const segunda = await comEscopo(orgA, envA, (tx) =>
      listarExecucoesSync(tx, { connectorId: conectorA, limite: 2, offset: 2 }),
    );
    expect(segunda.items).toHaveLength(1);
  });

  it("métricas de reconciliação respeitam o escopo ativo", async () => {
    const metricas = await comEscopo(orgA, envA, (tx) => metricasDeReconciliacao(tx));
    const a = metricas.find((m) => m.connectorId === conectorA);
    expect(a).toBeDefined();
    expect(a!.ultimaSyncStatus).toBe("succeeded");
    expect(a!.importedCount).toBeGreaterThan(0);
    expect(metricas).toHaveLength(1);
    expect(metricas[0]!.connectorId).toBe(conectorA);
  });
});
