import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { segredoSintetico } from "../support/secrets.js";
import { executarSyncNautobot } from "@/lib/sync/orchestrate.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";
import { listarExecucoesSync, listarCandidatos, listarConflitos } from "@/lib/sync/types.js";
import type { ClienteInventarioNautobot } from "@/lib/connectors/inventory-client.js";
import type { Ator } from "@/lib/connectors/types.js";

/**
 * T5xx · Orquestração de sync Nautobot (Inc 3A).
 *
 * Worker injetado: o que se prova aqui é a orquestração transacional, os
 * contadores e o isolamento por organização — não o transporte mTLS.
 */
describe("sync Nautobot", () => {
  let h: Harness;
  let orgA: string, envA: string, conectorA: string;
  let usuarioA: string;
  let servidorDoCofre: { close: () => void };

  const atorA: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  let inventarioMock: ReturnType<typeof criarInventarioMock>;

  function criarInventarioMock() {
    let resultados: {
      id: string;
      name: string;
      serial: string | null;
      primary_ip: string | null;
      site: string | null;
      manufacturer: string | null;
      model: string | null;
      status: string | null;
      tags?: string[];
    }[] = [];

    const cliente: ClienteInventarioNautobot = (entrada) => {
      if (entrada.resource && entrada.resource !== "devices") {
        return Promise.resolve({
          count: 0,
          results: [],
          nextOffset: null,
          resource: entrada.resource,
        });
      }
      return Promise.resolve({
        count: resultados.length,
        results: resultados,
        nextOffset: null,
        resource: "devices",
      });
    };

    return {
      cliente,
      definir: (r: typeof resultados) => { resultados = r; },
    };
  }

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const claimFalsa = () => Promise.resolve("claim-sync-teste");

  let seq = 0;
  const sincronizar = (org: string, env: string, ator: Ator, conector: string) =>
    executarSyncNautobot(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      `sync-${++seq}`,
      conector,
      claimFalsa,
      inventarioMock.cliente,
    );

  const provisionarOrg = async (nome: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`sync@${nome}.test`}, 'h') returning id`;
    const vaultPath = `org/${o!.id}/env/${e!.id}/credential/cred-${nome}`;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${o!.id}, ${e!.id}, ${`cred-${nome}`}, 'api_token', ${vaultPath}, ${u!.id}, 1)
      returning id`;
    const [k] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${o!.id}, ${e!.id}, 'nautobot', ${`https://nautobot.${nome}.test`}, ${c!.id})
      returning id`;

    await comEscopo(o!.id, e!.id, (tx) =>
      registrarDestino(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `dest-${nome}`, {
        kind: "prefix",
        value: "10.20.0.0/24",
      }),
    );

    return { org: o!.id, env: e!.id, usuario: u!.id, conector: k!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    inventarioMock = criarInventarioMock();

    const { createServer } = await import("node:http");
    const token = segredoSintetico("nb");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { token } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    servidorDoCofre = { close: () => srv.close() };
    process.env.BAO_ADDR = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    process.env.BAO_TOKEN = "token-de-teste";
    process.env.CONNECTOR_ALLOWLIST = ".test";

    const a = await provisionarOrg("synca");
    orgA = a.org; envA = a.env; conectorA = a.conector; usuarioA = a.usuario;
    atorA.userId = usuarioA;
  }, 180_000);

  afterAll(async () => {
    servidorDoCofre?.close();
    await h?.stop();
  });

  it("importa dispositivo novo do Nautobot", async () => {
    inventarioMock.definir([{
      id: "nb-import-1",
      name: "SW-Core",
      serial: "SN-IMPORT-1",
      primary_ip: "10.20.0.10/32",
      site: "DC1",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }]);

    const resumo = await sincronizar(orgA, envA, atorA, conectorA);
    expect(resumo).toMatchObject({ imported: 1, linked: 0, conflicts: 0, candidates: 0, status: "succeeded" });

    const [dev] = await comEscopo(orgA, envA, (tx) =>
      tx<{ origin: string; inventory_state: string; nautobot_external_id: string }[]>`
        select origin, inventory_state, nautobot_external_id from device
         where nautobot_external_id = 'nb-import-1'`,
    );
    expect(dev).toMatchObject({ origin: "nautobot_import", inventory_state: "reconciled", nautobot_external_id: "nb-import-1" });
  });

  it("cria candidato quando IP+site coincidem sem vínculo Nautobot", async () => {
    await comEscopo(orgA, envA, (tx) =>
      registrarDispositivo(tx, { orgId: orgA, environmentId: envA }, usuarioA, "cand-local", {
        name: "SW-Local",
        managementAddress: "10.20.0.20",
        vendorId: "cisco",
        platformId: "ios-xe",
        site: "dc1",
      }),
    );

    inventarioMock.definir([{
      id: "nb-cand-1",
      name: "SW-Nautobot",
      serial: null,
      primary_ip: "10.20.0.20",
      site: "DC1",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }]);

    const resumo = await sincronizar(orgA, envA, atorA, conectorA);
    expect(resumo).toMatchObject({ candidates: 1, status: "succeeded" });

    const candidatos = await comEscopo(orgA, envA, (tx) => listarCandidatos(tx));
    expect(candidatos.some((c) => c.nautobotExternalId === "nb-cand-1")).toBe(true);
  });

  it("detecta conflito estrutural em dispositivo já vinculado", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`insert into device (
            org_id, environment_id, name, management_address, management_port,
            vendor_id, platform_id, site, origin, inventory_state,
            nautobot_external_id, validation_state
          ) values (
            ${orgA}, ${envA}, 'Nome-Local', '10.20.0.30', 22,
            'cisco', 'ios-xe', 'DC1', 'nautobot_import', 'reconciled',
            'nb-conf-1', 'not_validated'
          )`,
    );

    inventarioMock.definir([{
      id: "nb-conf-1",
      name: "Nome-Canonico",
      serial: null,
      primary_ip: "10.20.0.30",
      site: "DC1",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }]);

    const resumo = await sincronizar(orgA, envA, atorA, conectorA);
    expect(resumo).toMatchObject({ conflicts: 1, status: "succeeded" });

    const conflitos = await comEscopo(orgA, envA, (tx) => listarConflitos(tx));
    expect(conflitos.some((c) => c.fieldName === "name")).toBe(true);

    const [dev] = await comEscopo(orgA, envA, (tx) =>
      tx<{ inventory_state: string }[]>`select inventory_state from device where nautobot_external_id = 'nb-conf-1'`,
    );
    expect(dev!.inventory_state).toBe("conflict");
  });

  it("grava execução de sync com contadores", async () => {
    const listagem = await comEscopo(orgA, envA, (tx) => listarExecucoesSync(tx));
    expect(listagem.items.length).toBeGreaterThan(0);
    expect(listagem.items[0]!.status).toMatch(/succeeded|failed/);
  });
});

describe("isolamento do sync Nautobot entre organizações", () => {
  let h: Harness;
  let orgA: string, envA: string, orgB: string, envB: string;
  let syncRunB: string;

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
        insert into app_user (login, password_hash) values (${`iso@${nome}.test`}, 'h') returning id`;
      const [c] = await h.admin<{ id: string }[]>`
        insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
        values (${o!.id}, ${e!.id}, 'cred', 'api_token', 'kv/test', ${u!.id}) returning id`;
      const [k] = await h.admin<{ id: string }[]>`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${o!.id}, ${e!.id}, 'nautobot', ${`https://nb.${nome}.test`}, ${c!.id}) returning id`;
      return { org: o!.id, env: e!.id, conector: k!.id };
    };

    const a = await criar("isoa");
    const b = await criar("isob");
    orgA = a.org; envA = a.env;
    orgB = b.org; envB = b.env;

    const [devB] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, origin, inventory_state, validation_state
      ) values (
        ${orgB}, ${envB}, 'Dev-B', '10.99.0.1', 22,
        'cisco', 'ios-xe', 'manual', 'pending_reconciliation', 'not_validated'
      ) returning id`;

    const [run] = await h.admin<{ id: string }[]>`
      insert into sync_run (org_id, environment_id, connector_id, status, correlation_id)
      values (${orgB}, ${envB}, ${b.conector}, 'succeeded', 'iso-b') returning id`;
    syncRunB = run!.id;

    await h.admin`
      insert into reconciliation_candidate (
        org_id, environment_id, sync_run_id, local_device_id,
        nautobot_external_id, match_kind, nautobot_name, nautobot_site, nautobot_address
      ) values (
        ${orgB}, ${envB}, ${syncRunB}, ${devB!.id},
        'nb-iso', 'ip_site', 'Remoto', 'DC', '10.99.0.1'
      )`;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("por IDENTIFICADOR DIRETO: A não alcança sync_run de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from sync_run where id = ${syncRunB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A não vê candidatos de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ nautobot_external_id: string }[]>`select nautobot_external_id from reconciliation_candidate`,
    );
    expect(linhas.map((l) => l.nautobot_external_id)).not.toContain("nb-iso");
  });

  it("por CONTAGEM: agregação de sync_run não vaza B", async () => {
    const [linha] = await comEscopo(orgA, envA, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from sync_run`,
    );
    expect(linha!.n).toBe("0");
  });

  it("A não consegue gravar candidato no escopo de B", async () => {
    const [devA] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, origin, inventory_state, validation_state
      ) values (
        ${orgA}, ${envA}, 'Dev-A', '10.88.0.1', 22,
        'cisco', 'ios-xe', 'manual', 'pending_reconciliation', 'not_validated'
      ) returning id`;

    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into reconciliation_candidate (
              org_id, environment_id, sync_run_id, local_device_id,
              nautobot_external_id, match_kind, nautobot_name, nautobot_site, nautobot_address
            ) values (
              ${orgB}, ${envB}, ${syncRunB}, ${devA!.id},
              'plantado', 'ip_site', 'X', 'Y', '10.0.0.1'
            )`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});
