import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  registrarDispositivo,
  invalidarVereditoPorCredencial,
  dispositivosPorCredencial,
} from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

describe("impacto de rotação/revogação em dispositivos", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, credencial: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('RotOrg', 'rotorg') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('rot@test', 'h') returning id`;
    usuario = u!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-shared', 'ssh_password', 'kv/rot', ${usuario}) returning id`;
    credencial = c!.id;

    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "seed", {
        kind: "prefix",
        value: "10.60.0.0/24",
      }),
    );

    for (let i = 1; i <= 2; i++) {
      await comEscopo((tx) =>
        registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, `c${i}`, {
          name: `Dev-${i}`,
          managementAddress: `10.60.0.${i}`,
          vendorId: "cisco",
          platformId: "ios-xe",
          credentialId: credencial,
        }),
      );
    }

    await h.admin`
      update device set validation_state = 'validated', credential_version_at_validation = 1
       where credential_id = ${credencial}`;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("lista dispositivos que compartilham credencial", async () => {
    const lista = await comEscopo((tx) => dispositivosPorCredencial(tx, credencial));
    expect(lista).toHaveLength(2);
  });

  it("invalidação marca validation_required nos validados", async () => {
    const n = await comEscopo((tx) => invalidarVereditoPorCredencial(tx, credencial));
    expect(n).toBe(2);

    const estados = await comEscopo((tx) =>
      tx<{ validation_state: string }[]>`
        select validation_state from device where credential_id = ${credencial}`,
    );
    expect(estados.every((e) => e.validation_state === "validation_required")).toBe(true);
  });

  it("not_validated permanece inalterado", async () => {
    const [d] = await comEscopo((tx) =>
      tx<{ id: string }[]>`
        insert into device
          (org_id, environment_id, name, management_address, vendor_id, platform_id,
           credential_id, validation_state)
        values (${org}, ${env}, 'Novo', '10.60.0.99', 'cisco', 'ios-xe',
                ${credencial}, 'not_validated')
        returning id`,
    );
    await comEscopo((tx) => invalidarVereditoPorCredencial(tx, credencial));
    const [linha] = await comEscopo((tx) =>
      tx<{ validation_state: string }[]>`
        select validation_state from device where id = ${d!.id}`,
    );
    expect(linha!.validation_state).toBe("not_validated");
  });
});
