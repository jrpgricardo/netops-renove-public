import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  registrarDispositivo,
  listarDispositivos,
  buscarDispositivo,
  EnderecoDuplicadoError,
  DestinoNaoAutorizadoError,
} from "@/lib/devices/registry.js";
import { listarCatalogo } from "@/lib/devices/catalog.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

describe("registro de dispositivos", () => {
  let h: Harness;
  let org: string, env: string, envB: string, usuario: string, credencial: string;

  const comEscopo = <T>(o: string, e: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${o}, true),
                      set_config('app.current_env', ${e}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DevReg', 'devreg') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [e2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'lab', 'lab') returning id`;
    envB = e2!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('devreg@test', 'h') returning id`;
    usuario = u!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-dev', 'ssh_password', 'kv/dev', ${usuario}) returning id`;
    credencial = c!.id;

    await comEscopo(org, env, (tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "seed", {
        kind: "prefix",
        value: "10.10.0.0/24",
      }),
    );
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("cadastra com origem manual e not_validated", async () => {
    const d = await comEscopo(org, env, (tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "c1", {
        name: "Core-1",
        managementAddress: "10.10.0.1",
        vendorId: "cisco",
        platformId: "ios-xe",
        credentialId: credencial,
      }),
    );
    expect(d.validationState).toBe("not_validated");
    expect(d.inventoryState).toBe("pending_reconciliation");
    expect(d.origin).toBe("manual");
  });

  it("recusa endereço duplicado no mesmo ambiente", async () => {
    await expect(
      comEscopo(org, env, (tx) =>
        registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "c2", {
          name: "Core-1b",
          managementAddress: "10.10.0.1",
          vendorId: "cisco",
          platformId: "ios-xe",
        }),
      ),
    ).rejects.toBeInstanceOf(EnderecoDuplicadoError);
  });

  it("permite mesmo endereço em outro ambiente", async () => {
    await comEscopo(org, envB, (tx) =>
      registrarDestino(tx, { orgId: org, environmentId: envB }, usuario, "seed-b", {
        kind: "host",
        value: "10.10.0.1",
      }),
    );
    const d = await comEscopo(org, envB, (tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: envB }, usuario, "c3", {
        name: "Lab-sw",
        managementAddress: "10.10.0.1",
        vendorId: "cisco",
        platformId: "ios-xe",
      }),
    );
    expect(d.managementAddress).toBe("10.10.0.1");
  });

  it("recusa destino fora da allowlist", async () => {
    await expect(
      comEscopo(org, env, (tx) =>
        registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, "c4", {
          name: "Fora",
          managementAddress: "192.168.99.1",
          vendorId: "cisco",
          platformId: "ios-xe",
        }),
      ),
    ).rejects.toBeInstanceOf(DestinoNaoAutorizadoError);
  });

  it("credencial de outro ambiente recusada pelo banco", async () => {
    await expect(
      comEscopo(org, envB, (tx) =>
        registrarDispositivo(tx, { orgId: org, environmentId: envB }, usuario, "c5", {
          name: "Cred errada",
          managementAddress: "10.10.0.2",
          vendorId: "cisco",
          platformId: "ios-xe",
          credentialId: credencial,
        }),
      ),
    ).rejects.toThrow();
  });

  it("lista só dispositivos do escopo", async () => {
    const lista = await comEscopo(org, env, (tx) => listarDispositivos(tx));
    expect(lista.every((d) => d.managementAddress.startsWith("10.10."))).toBe(true);
    const outro = await comEscopo(org, envB, (tx) => buscarDispositivo(tx, lista[0]!.id));
    expect(outro).toBeNull();
  });

  it("catálogo global inclui fabricantes seed", async () => {
    const cat = await listarCatalogo(h.admin);
    expect(cat.some((f) => f.id === "cisco" && f.platforms.some((p) => p.id === "ios-xe"))).toBe(true);
  });

  it("catálogo inclui plataforma cml (migration 0050)", async () => {
    const cat = await listarCatalogo(h.admin);
    const cisco = cat.find((f) => f.id === "cisco");
    expect(cisco?.platforms.some((p) => p.id === "cml")).toBe(true);
  });
});
