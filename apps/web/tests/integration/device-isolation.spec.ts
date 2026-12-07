import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

/**
 * T421 · Isolamento de dispositivos entre organizações (SR-001).
 */
describe("isolamento de dispositivos", () => {
  let h: Harness;
  let orgA: string, envA: string, deviceA: string;
  let orgB: string, envB: string, deviceB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const criarPar = async (nome: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`d@${nome}.test`}, 'h') returning id`;
    await comEscopo(o!.id, e!.id, (tx) =>
      registrarDestino(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `seed-${nome}`, {
        kind: "prefix",
        value: "10.20.0.0/24",
      }),
    );
    const d = await comEscopo(o!.id, e!.id, (tx) =>
      registrarDispositivo(tx, { orgId: o!.id, environmentId: e!.id }, u!.id, `c-${nome}`, {
        name: `sw-${nome}`,
        managementAddress: nome === "orga" ? "10.20.0.1" : "10.20.0.2",
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );
    return { org: o!.id, env: e!.id, device: d.id, usuario: u!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, device: deviceA } = await criarPar("orga"));
    ({ org: orgB, env: envB, device: deviceB } = await criarPar("orgb"));
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("por IDENTIFICADOR DIRETO: A não alcança dispositivo de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from device where id = ${deviceB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só o próprio", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from device`,
    );
    expect(linhas.map((l) => l.id)).toEqual([deviceA]);
  });

  it("por CONTAGEM: agregação não vaza existência alheia", async () => {
    const [linha] = await comEscopo(orgA, envA, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from device`,
    );
    expect(linha!.n).toBe("1");
  });

  it("endereço de B não aparece para A", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ management_address: string }[]>`select management_address from device`,
    );
    expect(linhas.map((l) => l.management_address)).not.toContain("10.20.0.2");
  });

  it("A não consegue REGISTRAR dispositivo no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into device
             (org_id, environment_id, name, management_address, vendor_id, platform_id)
           values (${orgB}, ${envB}, 'plantado', '10.20.0.99', 'cisco', 'ios-xe')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("allowlist de B invisível para A", async () => {
    const idsA = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from authorized_destination`,
    );
    const idsB = await comEscopo(orgB, envB, (tx) =>
      tx<{ id: string }[]>`select id from authorized_destination`,
    );
    expect(idsA).toHaveLength(1);
    expect(idsB).toHaveLength(1);
    expect(idsA[0]!.id).not.toBe(idsB[0]!.id);

    const cruzado = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from authorized_destination where id = ${idsB[0]!.id}`,
    );
    expect(cruzado).toHaveLength(0);
  });
});
