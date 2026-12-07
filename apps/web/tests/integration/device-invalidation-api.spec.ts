import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { startVault, type VaultHarness } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { OpenBaoVault } from "../../lib/vault/client.js";
import { setVaultForTests } from "../../lib/vault/provider.js";
import { segredoSintetico } from "../support/secrets.js";
import { registrarDispositivo } from "@/lib/devices/registry.js";
import { registrarDestino } from "@/lib/destinations/manage.js";

/**
 * FR-009 · Invalidação de veredito após rotação/revogação via rotas de credencial.
 */
describe("invalidação de veredito via API de credencial", () => {
  let h: Harness;
  let v: VaultHarness;
  let org: string, env: string, engId: string, usuario: string;
  let rotas: {
    credentials: typeof import("../../app/api/credentials/route.js");
    rotate: typeof import("../../app/api/credentials/[id]/rotate/route.js");
    revoke: typeof import("../../app/api/credentials/[id]/revoke/route.js");
  };

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
    });

  beforeAll(async () => {
    [h, v] = await Promise.all([startHarness(), startVault()]);
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('InvApi', 'invapi') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;

    const hash = await hashPassword("senha-longa-de-teste");
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('eng@inv.test', ${hash}) returning id`;
    engId = u!.id;
    usuario = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${engId}, 'engenheiro')`;

    await comEscopo((tx) =>
      registrarDestino(tx, { orgId: org, environmentId: env }, usuario, "seed", {
        kind: "prefix",
        value: "10.90.0.0/24",
      }),
    );

    rotas = {
      credentials: await import("../../app/api/credentials/route.js"),
      rotate: await import("../../app/api/credentials/[id]/rotate/route.js"),
      revoke: await import("../../app/api/credentials/[id]/revoke/route.js"),
    };
  }, 300_000);

  afterAll(async () => { await Promise.all([h?.stop(), v?.stop()]); });

  const abrirSessao = async (): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${engId}, ${org}, ${env}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const criarCredencial = async (alias: string) => {
    setVaultForTests(new OpenBaoVault(v.addr, v.appToken));
    const r = await rotas.credentials.POST(
      req("/api/credentials", {
        method: "POST",
        cookie: await abrirSessao(),
        body: JSON.stringify({ alias, authMethod: "api_token", secret: segredoSintetico() }),
      }),
    );
    expect(r.status).toBe(201);
    return (await r.json()) as { id: string };
  };

  const vincularValidado = async (credId: string, host: string) => {
    const d = await comEscopo((tx) =>
      registrarDispositivo(tx, { orgId: org, environmentId: env }, usuario, `c-${host}`, {
        name: `Dev ${host}`,
        managementAddress: host,
        vendorId: "cisco",
        platformId: "ios-xe",
        credentialId: credId,
      }),
    );
    await h.admin`
      update device set validation_state = 'validated', credential_version_at_validation = 1
       where id = ${d.id}`;
    return d.id;
  };

  it("rotação invalida dispositivos validados vinculados", async () => {
    const cred = await criarCredencial("rot-inv");
    await vincularValidado(cred.id, "10.90.0.1");

    setVaultForTests(new OpenBaoVault(v.addr, v.appToken));
    const r = await rotas.rotate.POST(
      req(`/api/credentials/${cred.id}/rotate`, {
        method: "POST",
        cookie: await abrirSessao(),
        body: JSON.stringify({ secret: segredoSintetico() }),
      }),
      { params: Promise.resolve({ id: cred.id }) },
    );
    expect(r.status).toBe(200);

    const [linha] = await comEscopo((tx) =>
      tx<{ validation_state: string }[]>`
        select validation_state from device where credential_id = ${cred.id}`,
    );
    expect(linha!.validation_state).toBe("validation_required");
  });

  it("revogação confirmada invalida dispositivos validados", async () => {
    const cred = await criarCredencial("rev-inv");
    await vincularValidado(cred.id, "10.90.0.2");

    setVaultForTests(new OpenBaoVault(v.addr, v.appToken));
    const previa = await rotas.revoke.POST(
      req(`/api/credentials/${cred.id}/revoke`, {
        method: "POST",
        cookie: await abrirSessao(),
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: cred.id }) },
    );
    expect(previa.status).toBe(409);

    setVaultForTests(new OpenBaoVault(v.addr, v.appToken));
    const r = await rotas.revoke.POST(
      req(`/api/credentials/${cred.id}/revoke`, {
        method: "POST",
        cookie: await abrirSessao(),
        body: JSON.stringify({ confirmed: true }),
      }),
      { params: Promise.resolve({ id: cred.id }) },
    );
    expect(r.status).toBe(200);

    const [linha] = await comEscopo((tx) =>
      tx<{ validation_state: string }[]>`
        select validation_state from device where credential_id = ${cred.id}`,
    );
    expect(linha!.validation_state).toBe("validation_required");
  });
});
