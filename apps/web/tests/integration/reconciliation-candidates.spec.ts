import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { segredoSintetico } from "../support/secrets.js";
import { executarSyncNautobot } from "@/lib/sync/orchestrate.js";
import { resolverCandidato, PromocaoError } from "@/lib/sync/promote.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";
import { listarCandidatos } from "@/lib/sync/types.js";
import type { ClienteInventarioNautobot } from "@/lib/connectors/inventory-client.js";
import type { Ator } from "@/lib/connectors/types.js";

/**
 * T5xx · Resolução de candidatos e vínculo automático por serial (Inc 3A).
 */
describe("candidatos de reconciliação", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, conector: string;
  let servidorDoCofre: { close: () => void };

  const ator: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  let resultadosRemotos: {
    id: string;
    name: string;
    serial: string | null;
    primary_ip: string | null;
    site: string | null;
    manufacturer: string | null;
    model: string | null;
    status: string | null;
  }[] = [];

  const clienteMock: ClienteInventarioNautobot = () =>
    Promise.resolve({
      count: resultadosRemotos.length,
      results: resultadosRemotos,
      nextOffset: null,
    });

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const claimFalsa = () => Promise.resolve("claim-cand-teste");
  let seq = 0;

  const sincronizar = () =>
    executarSyncNautobot(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      `cand-sync-${++seq}`,
      conector,
      claimFalsa,
      clienteMock,
    );

  beforeAll(async () => {
    h = await startHarness();

    const { createServer } = await import("node:http");
    const token = segredoSintetico("cand");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { token } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    servidorDoCofre = { close: () => srv.close() };
    process.env.BAO_ADDR = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    process.env.BAO_TOKEN = "token-de-teste";
    process.env.CONNECTOR_ALLOWLIST = ".test";

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Cand', 'cand') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('cand@test', 'h') returning id`;
    usuario = u!.id;
    ator.userId = usuario;

    const vaultPath = `org/${org}/env/${env}/credential/cred-cand`;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${org}, ${env}, 'cred-cand', 'api_token', ${vaultPath}, ${usuario}, 1) returning id`;
    const [k] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${org}, ${env}, 'nautobot', 'https://nautobot.cand.test', ${c!.id}) returning id`;
    conector = k!.id;

    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "dest-cand", {
        kind: "prefix",
        value: "10.30.0.0/24",
      }),
    );
  }, 180_000);

  afterAll(async () => {
    servidorDoCofre?.close();
    await h?.stop();
  });

  it("confirma candidato e vincula dispositivo local ao Nautobot", async () => {
    const local = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "conf-local", {
        name: "SW-Confirm",
        managementAddress: "10.30.0.10",
        vendorId: "cisco",
        platformId: "ios-xe",
        site: "site-a",
      }),
    );

    resultadosRemotos = [{
      id: "nb-confirm-1",
      name: "SW-NB-Confirm",
      serial: null,
      primary_ip: "10.30.0.10",
      site: "Site-A",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }];
    await sincronizar();

    const [cand] = await comEscopo((tx) => listarCandidatos(tx));
    expect(cand).toBeDefined();

    const resultado = await comEscopo((tx) =>
      resolverCandidato(tx, { orgId: org, environmentId: env }, usuario, "resolve-conf", cand!.id, "confirm"),
    );
    expect(resultado).toMatchObject({ status: "confirmed", deviceId: local.id });

    const [dev] = await comEscopo((tx) =>
      tx<{ nautobot_external_id: string; inventory_state: string; name: string }[]>`
        select nautobot_external_id, inventory_state, name from device where id = ${local.id}`,
    );
    expect(dev).toMatchObject({
      nautobot_external_id: "nb-confirm-1",
      inventory_state: "reconciled",
      name: "SW-NB-Confirm",
    });
  });

  it("rejeita candidato sem alterar o dispositivo local", async () => {
    const local = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "rej-local", {
        name: "SW-Reject",
        managementAddress: "10.30.0.20",
        vendorId: "cisco",
        platformId: "ios-xe",
        site: "site-b",
      }),
    );

    resultadosRemotos = [{
      id: "nb-reject-1",
      name: "SW-NB-Reject",
      serial: null,
      primary_ip: "10.30.0.20",
      site: "Site-B",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }];
    await sincronizar();

    const candidatos = await comEscopo((tx) => listarCandidatos(tx, "pending"));
    const cand = candidatos.find((c) => c.nautobotExternalId === "nb-reject-1");
    expect(cand).toBeDefined();

    const resultado = await comEscopo((tx) =>
      resolverCandidato(tx, { orgId: org, environmentId: env }, usuario, "resolve-rej", cand!.id, "reject"),
    );
    expect(resultado).toEqual({ status: "rejected" });

    const [dev] = await comEscopo((tx) =>
      tx<{ nautobot_external_id: string | null; name: string }[]>`
        select nautobot_external_id, name from device where id = ${local.id}`,
    );
    expect(dev!.nautobot_external_id).toBeNull();
    expect(dev!.name).toBe("SW-Reject");
  });

  it("vincula automaticamente por serial na sync", async () => {
    await comEscopo((tx) =>
      tx`insert into device (
            org_id, environment_id, name, management_address, management_port,
            vendor_id, platform_id, site, origin, inventory_state,
            serial_number, validation_state
          ) values (
            ${org}, ${env}, 'SW-Serial', '10.30.0.30', 22,
            'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation',
            'SN-AUTO-99', 'not_validated'
          )`,
    );

    resultadosRemotos = [{
      id: "nb-serial-1",
      name: "SW-NB-Serial",
      serial: "SN-AUTO-99",
      primary_ip: "10.30.0.99",
      site: "DC",
      manufacturer: "Cisco",
      model: "C9300",
      status: "active",
    }];

    const resumo = await sincronizar();
    expect(resumo).toMatchObject({ linked: 1, status: "succeeded" });

    const [dev] = await comEscopo((tx) =>
      tx<{ nautobot_external_id: string; inventory_state: string; name: string }[]>`
        select nautobot_external_id, inventory_state, name from device
         where lower(serial_number) = lower('SN-AUTO-99')`,
    );
    expect(dev).toMatchObject({
      nautobot_external_id: "nb-serial-1",
      inventory_state: "reconciled",
      name: "SW-NB-Serial",
    });
  });

  it("recusa resolver candidato inexistente", async () => {
    await expect(
      comEscopo((tx) =>
        resolverCandidato(
          tx, { orgId: org, environmentId: env }, usuario, "resolve-x",
          "00000000-0000-4000-8000-000000000099", "confirm",
        ),
      ),
    ).rejects.toBeInstanceOf(PromocaoError);
  });
});
