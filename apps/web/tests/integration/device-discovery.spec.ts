import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { criarRedisFalso } from "../support/fake-redis.js";
import { validarDispositivo } from "@/lib/devices/validate.js";
import {
  adotarCampoDescoberto,
  montarComparacaoDescoberta,
  obterVisaoDescoberta,
  buscarSaidaBrutaDescoberta,
} from "@/lib/devices/discovery.js";
import type { ClienteValidacaoWorker } from "@/lib/devices/worker-client.js";
import type { Ator } from "@/lib/devices/types.js";

vi.mock("@/lib/redis/client.js", () => ({
  obterClienteRedis: () => Promise.resolve(criarRedisFalso()),
  urlRedis: () => "redis://fake",
  estadoRedis: () => Promise.resolve("disponivel" as const),
  fecharRedis: () => Promise.resolve(undefined),
}));

describe("descoberta — divergências e mascaramento (T443)", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, credencial: string, dispositivo: string;
  const ator: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  const workerComDivergencia: ClienteValidacaoWorker = () =>
    Promise.resolve({
      verdict: "success",
      durationMs: 80,
      sanitizedError: null,
      observedFingerprint: "fp-desc",
      observedFingerprintKind: "ssh",
      discovery: {
        reportedHostname: "sw-real",
        reportedVendor: "cisco",
        reportedModel: null,
        osVersion: "17.9",
        serialNumber: "SER123",
        uptimeSeconds: 3600,
        interfaceCount: 12,
        partial: false,
        rawRedacted: "password 7 [redigido]\nhostname sw-real",
      },
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DEVICE_INSTALLATION_ALLOWLIST = "10.90.0.1,.cliente.test";

    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { password: "senha-secreta-longa" } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    process.env.BAO_ADDR = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    process.env.BAO_TOKEN = "x";

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('DiscOrg', 'discorg') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('disc@test', 'h') returning id`;
    usuario = u!.id;
    ator.userId = usuario;

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await tx`
        insert into authorized_destination (org_id, environment_id, kind, value, priority, created_by)
        values (${org}, ${env}, 'host', '10.90.0.1', 0, ${usuario})`;
    });

    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${org}, ${env}, 'ssh', 'ssh_password', ${`org/${org}/env/${env}/credential/ssh`}, ${usuario}, 1)
      returning id`;
    credencial = c!.id;

    const [d] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id, known_host_fingerprint)
      values (${org}, ${env}, 'sw-wrong', '10.90.0.1', 'juniper', 'junos', ${credencial}, 'fp-desc') returning id`;
    dispositivo = d!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const claimFalsa = () => Promise.resolve("claim-teste");

  it("validação grava descoberta e destaca divergência de fabricante", async () => {
    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "disc-1",
      dispositivo,
      claimFalsa,
      workerComDivergencia,
    );
    expect("recusado" in r).toBe(false);

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      const visao = await obterVisaoDescoberta(tx, dispositivo);
      expect(visao!.temDivergencia).toBe(true);
      const fab = visao!.campos.find((c) => c.campo === "vendorId");
      expect(fab?.divergente).toBe(true);
      expect(fab?.declarado).toBe("juniper");
      expect(fab?.descoberto).toBe("cisco");
    });
  });

  it("adoção explícita atualiza cadastro e grava auditoria before/after", async () => {
    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      const depois = await adotarCampoDescoberto(
        tx,
        { orgId: org, environmentId: env },
        usuario,
        ator.principal,
        "adopt-1",
        dispositivo,
        "vendorId",
      );
      expect(depois.campos.find((c) => c.campo === "vendorId")?.divergente).toBe(false);
    });

    const [dev] = await h.admin<{ vendor_id: string }[]>`
      select vendor_id from device where id = ${dispositivo}`;
    expect(dev!.vendor_id).toBe("cisco");

    const [audit] = await h.admin<{ params_masked: Record<string, string> }[]>`
      select params_masked from audit_log
       where action = 'device.adopt' and target_id = ${dispositivo}
       order by occurred_at desc limit 1`;
    expect(audit!.params_masked.from).toBe("juniper");
    expect(audit!.params_masked.to).toBe("cisco");
  });

  it("saída bruta mascarada não expõe segredo", async () => {
    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      const bruta = await buscarSaidaBrutaDescoberta(tx, dispositivo);
      expect(bruta).not.toBeNull();
      expect(bruta!.contentRedacted).toContain("[redigido]");
      expect(bruta!.contentRedacted).not.toMatch(/senha-secreta|password 7 abc/i);
    });
  });

  it("revalidação substitui descoberta obsoleta", async () => {
    const workerNovo: ClienteValidacaoWorker = () =>
      Promise.resolve({
        verdict: "success",
        durationMs: 50,
        sanitizedError: null,
        observedFingerprint: "fp-desc",
        observedFingerprintKind: "ssh",
        discovery: {
          reportedHostname: "sw-wrong",
          reportedVendor: "cisco",
          reportedModel: null,
          osVersion: "17.9",
          serialNumber: null,
          uptimeSeconds: null,
          interfaceCount: null,
          partial: false,
          rawRedacted: "hostname sw-wrong",
        },
      });

    await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "disc-2",
      dispositivo,
      claimFalsa,
      workerNovo,
    );

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      const visao = await obterVisaoDescoberta(tx, dispositivo);
      expect(visao!.temDivergencia).toBe(false);
      expect(montarComparacaoDescoberta(
        { id: dispositivo, name: "sw-wrong", vendorId: "cisco", platformId: "junos" },
        visao!.discovery,
      ).temDivergencia).toBe(false);
    });
  });
});
