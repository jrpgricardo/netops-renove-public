import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  listarDestinos,
  registrarDestino,
  removerDestino,
  avaliarNoEscopo,
} from "@/lib/destinations/manage.js";

describe("destinos autorizados", () => {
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
      insert into organization (name, slug) values ('DestOrg', 'destorg') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('dest@test', 'h') returning id`;
    usuario = u!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("CRUD e auditoria atômica", async () => {
    const criado = await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "corr-1", {
        kind: "host",
        value: "10.30.0.1",
      }),
    );
    expect(criado.value).toBe("10.30.0.1");

    const lista = await comEscopo((tx) => listarDestinos(tx));
    expect(lista.some((d) => d.id === criado.id)).toBe(true);

    const [audit] = await h.admin<{ action: string }[]>`
      select action from audit_log where target_id = ${criado.id} limit 1`;
    expect(audit?.action).toBe("destination.create");

    const ok = await comEscopo((tx) =>
      removerDestino(tx, { orgId: org, environmentId: env }, usuario, "corr-2", criado.id),
    );
    expect(ok).toBe(true);
  });

  it("avalia host, prefixo e nega fora da lista", async () => {
    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "corr-3", {
        kind: "prefix",
        value: "10.40.0.0/24",
        priority: 10,
      }),
    );
    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "corr-4", {
        kind: "host",
        value: "10.50.0.5",
      }),
    );

    const dentro = await comEscopo((tx) => avaliarNoEscopo(tx, "10.40.0.99"));
    expect(dentro.covered).toBe(true);

    const host = await comEscopo((tx) => avaliarNoEscopo(tx, "10.50.0.5"));
    expect(host.covered).toBe(true);

    const fora = await comEscopo((tx) => avaliarNoEscopo(tx, "192.168.1.1"));
    expect(fora.covered).toBe(false);
  });
});
