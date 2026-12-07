import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { promoverDispositivo } from "@/lib/sync/promote.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

/**
 * T5xx · Promoção explícita de dispositivo manual com dados Nautobot (Inc 3A).
 */
describe("promoção de dispositivo", () => {
  let h: Harness;
  let org: string, env: string, usuario: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Promote', 'promote') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('promote@test', 'h') returning id`;
    usuario = u!.id;

    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "dest-prom", {
        kind: "prefix",
        value: "10.40.0.0/24",
      }),
    );
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("promove dispositivo manual com confirmação explícita", async () => {
    const local = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-1", {
        name: "SW-Manual",
        managementAddress: "10.40.0.10",
        vendorId: "cisco",
        platformId: "ios-xe",
        site: "Filial",
      }),
    );

    const resultado = await comEscopo((tx) =>
      promoverDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-corr", local.id, {
        nautobotExternalId: "nb-prom-1",
        name: "SW-Nautobot",
        site: "Filial-NB",
        managementAddress: "10.40.0.10",
        manufacturer: "Cisco",
        model: "C9300",
        serial: "SN-PROM-1",
        confirm: true,
      }),
    );
    expect(resultado).toMatchObject({ deviceId: local.id, inventoryState: "reconciled" });

    const [dev] = await comEscopo((tx) =>
      tx<{ name: string; site: string; nautobot_external_id: string; inventory_state: string }[]>`
        select name, site, nautobot_external_id, inventory_state from device where id = ${local.id}`,
    );
    expect(dev).toMatchObject({
      name: "SW-Nautobot",
      site: "Filial-NB",
      nautobot_external_id: "nb-prom-1",
      inventory_state: "reconciled",
    });

    const [ev] = await h.admin<{ action: string }[]>`
      select action from audit_log where correlation_id = 'prom-corr'`;
    expect(ev!.action).toBe("device.promote");
  });

  it("recusa promoção sem confirmação", async () => {
    const local = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-2", {
        name: "SW-Sem-Confirm",
        managementAddress: "10.40.0.20",
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );

    await expect(
      comEscopo((tx) =>
        promoverDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-nc", local.id, {
          nautobotExternalId: "nb-prom-2",
          name: "X",
          site: "Y",
          managementAddress: "10.40.0.20",
          manufacturer: null,
          model: null,
          serial: null,
          confirm: false as unknown as true,
        }),
      ),
    ).rejects.toMatchObject({ motivo: "confirmacao_obrigatoria" });
  });

  it("recusa promoção em dispositivo já reconciliado importado", async () => {
    const [importado] = await comEscopo((tx) =>
      tx<{ id: string }[]>`
        insert into device (
          org_id, environment_id, name, management_address, management_port,
          vendor_id, platform_id, origin, inventory_state,
          nautobot_external_id, validation_state
        ) values (
          ${org}, ${env}, 'Importado', '10.40.0.30', 22,
          'cisco', 'ios-xe', 'nautobot_import', 'reconciled',
          'nb-ja-vinc', 'not_validated'
        ) returning id`,
    );

    await expect(
      comEscopo((tx) =>
        promoverDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-imp", importado!.id, {
          nautobotExternalId: "nb-outro",
          name: "Tentativa",
          site: "Z",
          managementAddress: "10.40.0.30",
          manufacturer: null,
          model: null,
          serial: null,
          confirm: true,
        }),
      ),
    ).rejects.toMatchObject({ motivo: "promocao_nao_aplicavel" });
  });

  it("recusa nautobot_external_id já em uso por outro dispositivo", async () => {
    await comEscopo((tx) =>
      tx`insert into device (
            org_id, environment_id, name, management_address, management_port,
            vendor_id, platform_id, origin, inventory_state,
            nautobot_external_id, validation_state
          ) values (
            ${org}, ${env}, 'Ocupante', '10.40.0.40', 22,
            'cisco', 'ios-xe', 'nautobot_import', 'reconciled',
            'nb-ocupado', 'not_validated'
          )`,
    );

    const local = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-dup", {
        name: "SW-Dup",
        managementAddress: "10.40.0.41",
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );

    await expect(
      comEscopo((tx) =>
        promoverDispositivo(tx, { orgId: org, environmentId: env }, usuario, "prom-dup-c", local.id, {
          nautobotExternalId: "nb-ocupado",
          name: "Dup",
          site: "S",
          managementAddress: "10.40.0.41",
          manufacturer: null,
          model: null,
          serial: null,
          confirm: true,
        }),
      ),
    ).rejects.toMatchObject({ motivo: "nautobot_id_em_uso" });
  });
});
