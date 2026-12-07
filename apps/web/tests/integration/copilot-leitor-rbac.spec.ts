import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T640 · Leitor consulta escopo limitado (spec.md US5, matriz-4 "leitor ✔").
 */
type RotaQuery = { POST: (req: Request) => Promise<Response> };

describe("leitor com escopo RBAC limitado no Copiloto", () => {
  let h: Harness;
  let org: string, env: string, leitorId: string;
  let rotaQuery: RotaQuery;

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  const perguntar = async (question: string, cookie: string) =>
    rotaQuery.POST(
      new Request("http://netops.test/api/copilot/query", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ question }),
      }),
    );

  beforeAll(async () => {
    rotaQuery = await import("../../app/api/copilot/query/route.js");
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('copilot-leitor', ${`copilot-leitor-${Date.now()}`}) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('leitor-copilot@test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    leitorId = u!.id;

    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${leitorId}, 'leitor')`;

    await h.admin`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${org}, ${env}, 'rtr-leitor-01', '10.99.0.1', 22,
        'cisco', 'ios-xe', 'DC-LAB', 'manual', 'pending_reconciliation', 'stale'
      )`;

    const [cred] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred-leitor', 'ssh_password', 'netops/cred-leitor', ${leitorId})
      returning id`;

    await h.admin`
      insert into connector (org_id, environment_id, kind, base_url, credential_id, status)
      values (${org}, ${env}, 'nautobot', 'https://nautobot.cliente.test', ${cred!.id}, 'ativo')`;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("leitor com `device.read` recebe fatos de dispositivo, não indisponibilidade", async () => {
    const cookie = await abrirSessao(leitorId);
    const r = await perguntar("Por que o dispositivo 10.99.0.1 está inválido?", cookie);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as {
      facts: { source: { type: string } }[];
      sources: { type: string }[];
      unavailable: { domain: string; reason: string }[];
    };
    const dominiosComFato = new Set([
      ...corpo.facts.map((f) => f.source.type),
      ...corpo.sources.map((s) => s.type),
    ]);
    expect(dominiosComFato.has("device") || dominiosComFato.has("validation_attempt")).toBe(true);
    expect(corpo.unavailable.some((u) => u.domain === "device")).toBe(false);
  });

  it("leitor SEM `connector.read` recebe conector em `unavailable[]`, nunca 403 (SR-003)", async () => {
    const cookie = await abrirSessao(leitorId);
    const r = await perguntar("Qual o último sync do conector Nautobot?", cookie);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { unavailable: { domain: string; reason: string }[] };
    const conector = corpo.unavailable.find((u) =>
      u.domain === "connector" || u.domain === "sync" || u.domain === "sync_run",
    );
    expect(conector, JSON.stringify(corpo.unavailable)).toBeDefined();
    expect(conector!.reason).toBe("permission_denied");
  });

  it("a indisponibilidade por permissão não revela dado de outra organização", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('alheia-leitor', ${`alheia-leitor-${Date.now()}`})
      returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod') returning id`;
    const [credB] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${outra!.id}, ${outroEnv!.id}, 'cred-b', 'ssh_password', 'netops/cred-b', ${leitorId})
      returning id`;
    const [conectorAlheio] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id, status)
      values (${outra!.id}, ${outroEnv!.id}, 'nautobot', 'https://alheio.cliente.test', ${credB!.id}, 'ativo')
      returning id`;

    const cookie = await abrirSessao(leitorId);
    const r = await perguntar("Qual o status do conector Nautobot?", cookie);
    const texto = JSON.stringify(await r.json());
    expect(texto).not.toContain(conectorAlheio!.id);
  });
});
