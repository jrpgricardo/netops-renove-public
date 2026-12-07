import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";
import { buscarVinculo, salvarVinculo } from "@/lib/devices/oxidized-vinculo.js";

describe("isolamento do vínculo Oxidized", () => {
  let h: Harness;
  let orgA: string, envA: string, deviceA: string, usuarioA: string;
  let orgB: string, envB: string, deviceB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const criarPar = async (nome: string, endereco: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`ox@${nome}.test`}, 'h') returning id`;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential
        (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${o!.id}, ${e!.id}, ${`cred-${nome}`}, 'api_token',
              ${`org/${o!.id}/env/${e!.id}/credential/cred-${nome}`}, ${u!.id})
      returning id`;
    const [k] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${o!.id}, ${e!.id}, 'oxidized', ${`https://oxidized.${nome}.test`}, ${c!.id})
      returning id`;
    await comEscopo(o!.id, e!.id, (tx) =>
      registrarDestino(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `seed-${nome}`, {
        kind: "prefix",
        value: "10.21.0.0/24",
      }),
    );
    const d = await comEscopo(o!.id, e!.id, (tx) =>
      registrarDispositivo(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `c-${nome}`, {
        name: `sw-${nome}`,
        managementAddress: endereco,
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );
    return { org: o!.id, env: e!.id, device: d.id, usuario: u!.id, conector: k!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, device: deviceA, usuario: usuarioA } = await criarPar("orga-ox", "10.21.0.1"));
    ({ org: orgB, env: envB, device: deviceB } = await criarPar("orgb-ox", "10.21.0.2"));
    const conectorA = (
      await h.admin<{ id: string }[]>`select id from connector where org_id = ${orgA}`
    )[0]!.id;
    await comEscopo(orgA, envA, (tx) =>
      salvarVinculo(tx, { orgId: orgA, environmentId: envA }, usuarioA, "c-orga-ox", deviceA, conectorA, "sw-core", null),
    );
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("organização B não lê o vínculo de A", async () => {
    const visto = await comEscopo(orgB, envB, (tx) => buscarVinculo(tx, deviceA));
    expect(visto).toBeNull();
    const linhas = await comEscopo(orgB, envB, (tx) =>
      tx<{ device_id: string }[]>`select device_id from device_oxidized_node`,
    );
    expect(linhas.map((l) => l.device_id)).not.toContain(deviceA);
    expect(deviceB).not.toBe(deviceA);
  });
});
