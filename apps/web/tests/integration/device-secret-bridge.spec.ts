import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { criarRedisFalso } from "../support/fake-redis.js";
import { resolverSegredoParaValidacao } from "@/lib/devices/secret-bridge.js";
import type { Ator } from "@/lib/devices/types.js";

vi.mock("@/lib/redis/client.js", () => ({
  obterClienteRedis: () => Promise.resolve(criarRedisFalso()),
  urlRedis: () => "redis://fake",
  estadoRedis: () => Promise.resolve("disponivel" as const),
  fecharRedis: () => Promise.resolve(undefined),
}));

describe("ponte de segredo de dispositivo", () => {
  let h: Harness;
  let org: string, env: string, usuario: string;
  let credencial: string;
  let dispositivo: string, dispositivoSemCred: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const engenheiro: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };
  const gestor: Ator = { userId: "", principal: { role: "gestor", unitRestriction: [] } };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DEVICE_INSTALLATION_ALLOWLIST = "10.90.0.1,.cliente.test";

    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { password: `efemero-${Date.now()}` } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const porta = (srv.address() as { port: number }).port;
    process.env.BAO_ADDR = `http://127.0.0.1:${porta}`;
    process.env.BAO_TOKEN = "token-de-teste";

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DevPonte', 'devponte') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('devponte@test', 'h') returning id`;
    usuario = u!.id;
    engenheiro.userId = usuario;
    gestor.userId = usuario;

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await tx`
        insert into authorized_destination (org_id, environment_id, kind, value, priority, created_by)
        values (${org}, ${env}, 'prefix', '10.90.0.0/24', 0, ${usuario})`;
    });

    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${org}, ${env}, 'ssh', 'ssh_password', ${`org/${org}/env/${env}/credential/ssh`}, ${usuario}, 1)
      returning id`;
    credencial = c!.id;

    const [d] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id)
      values (${org}, ${env}, 'sw1', '10.90.0.1', 'cisco', 'ios-xe', ${credencial}) returning id`;
    dispositivo = d!.id;
    const [d2] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id)
      values (${org}, ${env}, 'sw2', '10.90.0.2', 'cisco', 'ios-xe') returning id`;
    dispositivoSemCred = d2!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  it("engenheiro com device.validate resolve segredo", async () => {
    const r = await comEscopo((tx) =>
      resolverSegredoParaValidacao(tx, { orgId: org, environmentId: env }, engenheiro, "c1", dispositivo),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.values(r.alvo.segredo.fields).join('').length).toBeGreaterThan(0);
      expect(r.alvo.deviceId).toBe(dispositivo);
    }
  });

  it("gestor sem device.validate é recusado", async () => {
    const r = await comEscopo((tx) =>
      resolverSegredoParaValidacao(tx, { orgId: org, environmentId: env }, gestor, "c2", dispositivo),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("sem_permissao");
  });

  it("sem credencial vinculada recusa", async () => {
    const r = await comEscopo((tx) =>
      resolverSegredoParaValidacao(tx, { orgId: org, environmentId: env }, engenheiro, "c3", dispositivoSemCred),
    );
    expect(r.ok).toBe(false);
  });

  it("versão de credencial divergente recusa", async () => {
    const r = await comEscopo((tx) =>
      resolverSegredoParaValidacao(
        tx, { orgId: org, environmentId: env }, engenheiro, "c4", dispositivo, 99,
      ),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("versao_credencial_indisponivel");
  });

  it("cofre 404 vira segredo_inexistente", async () => {
    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(404, { "content-type": "application/json" });
      res.end("{}");
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const porta = (srv.address() as { port: number }).port;
    const prev = process.env.BAO_ADDR;
    process.env.BAO_ADDR = `http://127.0.0.1:${porta}`;
    try {
      const r = await comEscopo((tx) =>
        resolverSegredoParaValidacao(tx, { orgId: org, environmentId: env }, engenheiro, "c5", dispositivo),
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.motivo).toBe("segredo_inexistente");
    } finally {
      process.env.BAO_ADDR = prev;
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it("nenhum segundo chamador importa secret-bridge de dispositivo", () => {
    const raiz = join(process.cwd());
    const proibidos: string[] = [];
    const permitidos = new Set([
      "lib/devices/secret-bridge.ts",
      "tests/integration/device-secret-bridge.spec.ts",
      "lib/devices/validate.ts",
      "lib/devices/napalm-facts.ts",
      "lib/automacao/routeros-vlan-live-precheck-runner.ts",
      "tests/unit/automacao-routeros-vlan-live-precheck-runner.spec.ts",
      // Unitário que só mocka a ponte (não é chamador de produção).
      "tests/unit/napalm-facts-coleta.spec.ts",
      "tests/unit/device-bridge-token.spec.ts",
    ]);
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) {
          if (nome === "node_modules") continue;
          varrer(caminho);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(nome)) continue;
        const rel = caminho.slice(raiz.length + 1);
        if (permitidos.has(rel)) continue;
        const fonte = readFileSync(caminho, "utf8");
        if (/from\s+["'][^"']*devices\/secret-bridge(\.js)?["']/.test(fonte)) {
          proibidos.push(rel);
        }
      }
    };
    varrer(raiz);
    expect(proibidos).toEqual([]);
  });
});
