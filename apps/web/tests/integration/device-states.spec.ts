import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { criarRedisFalso } from "../support/fake-redis.js";
import { validarDispositivo } from "@/lib/devices/validate.js";
import { confirmarIdentidadeHost } from "@/lib/devices/host-identity.js";
import type { ClienteValidacaoWorker } from "@/lib/devices/worker-client.js";
import type { Ator } from "@/lib/devices/types.js";

vi.mock("@/lib/redis/client.js", () => ({
  obterClienteRedis: () => Promise.resolve(criarRedisFalso()),
  urlRedis: () => "redis://fake",
  estadoRedis: () => Promise.resolve("disponivel" as const),
  fecharRedis: () => Promise.resolve(undefined),
}));

describe("validação de dispositivo — Fase A", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, credencial: string, dispositivo: string;
  const ator: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  const workerSucesso: ClienteValidacaoWorker = () =>
    Promise.resolve({
    verdict: "success",
    durationMs: 100,
    sanitizedError: null,
    observedFingerprint: "fp-teste-abc",
    observedFingerprintKind: "ssh",
    discovery: {
      reportedHostname: "sw-core",
      reportedVendor: "cisco",
      reportedModel: null,
      osVersion: "17.9",
      serialNumber: "ABC123",
      uptimeSeconds: null,
      interfaceCount: 24,
      partial: false,
      rawRedacted: "hostname sw-core",
    },
  });

  const workerAuthFalha: ClienteValidacaoWorker = () =>
    Promise.resolve({
      verdict: "auth_failure",
      durationMs: 50,
      sanitizedError: null,
      observedFingerprint: null,
      observedFingerprintKind: null,
      discovery: null,
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DEVICE_INSTALLATION_ALLOWLIST = "10.90.0.1,10.90.0.2,.cliente.test";
    process.env.BAO_ADDR = "http://127.0.0.1:1";
    process.env.BAO_TOKEN = "x";

    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { password: "senha-teste-longa" } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    process.env.BAO_ADDR = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('ValDev', 'valdev') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('val@test', 'h') returning id`;
    usuario = u!.id;
    ator.userId = usuario;

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await tx`
        insert into authorized_destination (org_id, environment_id, kind, value, priority, created_by)
        values (${org}, ${env}, 'host', '10.90.0.1', 0, ${usuario}),
               (${org}, ${env}, 'host', '10.90.0.2', 0, ${usuario})`;
    });

    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${org}, ${env}, 'ssh', 'ssh_password', ${`org/${org}/env/${env}/credential/ssh`}, ${usuario}, 1)
      returning id`;
    credencial = c!.id;

    const [d] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id)
      values (${org}, ${env}, 'sw-val', '10.90.0.1', 'cisco', 'ios-xe', ${credencial}) returning id`;
    dispositivo = d!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const claimFalsa = () => Promise.resolve("claim-teste");

  it("primeira validação bem-sucedida exige confirmação de identidade", async () => {
    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-1",
      dispositivo,
      claimFalsa,
      workerSucesso,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("host_identity_pending");
      expect(r.observedFingerprint).toBe("fp-teste-abc");
    }

    const [dev] = await h.admin<{ pending_host_fingerprint: string | null }[]>`
      select pending_host_fingerprint from device where id = ${dispositivo}`;
    expect(dev!.pending_host_fingerprint).toBe("fp-teste-abc");
  });

  it("confirmação explícita fixa identidade", async () => {
    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      const info = await confirmarIdentidadeHost(
        tx,
        { orgId: org, environmentId: env },
        usuario,
        ator.principal,
        "conf-1",
        dispositivo,
      );
      expect(info.knownHostFingerprint).toBe("fp-teste-abc");
      expect(info.pendingHostFingerprint).toBeNull();
    });
  });

  it("falha de autenticação não expõe segredo", async () => {
    const [d2] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id)
      values (${org}, ${env}, 'sw-bad', '10.90.0.2', 'cisco', 'ios-xe', ${credencial}) returning id`;

    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-2",
      d2!.id,
      claimFalsa,
      workerAuthFalha,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("auth_failure");
      expect(JSON.stringify(r)).not.toMatch(/senha-teste|password/i);
    }
  });

  it("confirmação sem pendência e sem permissão são recusadas", async () => {
    const { ConfirmacaoHostError } = await import("@/lib/devices/host-identity.js");
    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await expect(
        confirmarIdentidadeHost(
          tx,
          { orgId: org, environmentId: env },
          usuario,
          { role: "gestor", unitRestriction: [] },
          "conf-deny",
          dispositivo,
        ),
      ).rejects.toBeInstanceOf(ConfirmacaoHostError);

      await expect(
        confirmarIdentidadeHost(
          tx,
          { orgId: org, environmentId: env },
          usuario,
          ator.principal,
          "conf-nopend",
          dispositivo,
        ),
      ).rejects.toMatchObject({ motivo: "identidade_nao_pendente" });
    });
  });

  it("segunda validação com fingerprint divergente marca untrusted", async () => {
    const workerDivergente: ClienteValidacaoWorker = () =>
      Promise.resolve({
        verdict: "success",
        durationMs: 10,
        sanitizedError: null,
        observedFingerprint: "fp-diferente",
        observedFingerprintKind: "ssh",
        discovery: null,
      });
    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-untrusted",
      dispositivo,
      claimFalsa,
      workerDivergente,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("host_identity_untrusted");
    }
  });

  it("falha de canal do worker é recusa, não exceção", async () => {
    const { CanalDoWorkerError } = await import("@/lib/devices/worker-client.js");
    const canalQuebrado: ClienteValidacaoWorker = () =>
      Promise.reject(new CanalDoWorkerError("canal_indisponivel"));
    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-canal",
      dispositivo,
      claimFalsa,
      canalQuebrado,
    );
    expect("recusado" in r && r.recusado).toBe(true);
    if ("recusado" in r && r.recusado) {
      expect(r.motivo).toContain("canal_interno");
    }
  });

  it("validação com sucesso e identidade já conhecida grava validated", async () => {
    const workerOk: ClienteValidacaoWorker = () =>
      Promise.resolve({
        verdict: "success",
        durationMs: 20,
        sanitizedError: null,
        observedFingerprint: "fp-teste-abc",
        observedFingerprintKind: "ssh",
        discovery: {
          reportedHostname: "sw-core",
          reportedVendor: "cisco",
          reportedModel: "C9300",
          osVersion: "17.9",
          serialNumber: "ABC",
          uptimeSeconds: 100,
          interfaceCount: 48,
          partial: false,
          rawRedacted: "hostname sw-core",
        },
      });
    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-ok",
      dispositivo,
      claimFalsa,
      workerOk,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("success");
    }
  });
});

describe("validação de dispositivo — Fase B descoberta parcial", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, credencial: string;
  const ator: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  const workerParcialJunos: ClienteValidacaoWorker = () =>
    Promise.resolve({
      verdict: "success",
      durationMs: 80,
      sanitizedError: null,
      observedFingerprint: "fp-junos",
      observedFingerprintKind: "ssh",
      discovery: {
        reportedHostname: null,
        reportedVendor: null,
        reportedModel: null,
        osVersion: null,
        serialNumber: null,
        uptimeSeconds: null,
        interfaceCount: null,
        partial: true,
        rawRedacted: null,
      },
    });

  const workerParcialRouteros: ClienteValidacaoWorker = () =>
    Promise.resolve({
      verdict: "success",
      durationMs: 90,
      sanitizedError: null,
      observedFingerprint: "fp-ros",
      observedFingerprintKind: "ssh",
      discovery: {
        reportedHostname: null,
        reportedVendor: "mikrotik",
        reportedModel: null,
        osVersion: null,
        serialNumber: null,
        uptimeSeconds: null,
        interfaceCount: null,
        partial: true,
        rawRedacted: null,
      },
    });

  beforeAll(async () => {
    h = await startHarness();
    process.env.DEVICE_INSTALLATION_ALLOWLIST = "10.90.0.3,10.90.0.4";
    process.env.BAO_ADDR = "http://127.0.0.1:1";
    process.env.BAO_TOKEN = "x";

    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { data: { password: "senha-teste-longa" } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    process.env.BAO_ADDR = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('ValDevB', 'valdevb') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('valb@test', 'h') returning id`;
    usuario = u!.id;
    ator.userId = usuario;

    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, vault_version)
      values (${org}, ${env}, 'ssh', 'ssh_password', ${`org/${org}/env/${env}/credential/ssh`}, ${usuario}, 1)
      returning id`;
    credencial = c!.id;

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      await tx`
        insert into authorized_destination (org_id, environment_id, kind, value, priority, created_by)
        values (${org}, ${env}, 'host', '10.90.0.3', 0, ${usuario}),
               (${org}, ${env}, 'host', '10.90.0.4', 0, ${usuario})`;
    });
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  const claimFalsa = () => Promise.resolve("claim-fase-b");

  it("Junos — conectividade ok com descoberta parcial grava partial=true", async () => {
    const [d] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id)
      values (${org}, ${env}, 'junos-partial', '10.90.0.3', 'juniper', 'junos', ${credencial}) returning id`;

    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-junos-partial",
      d!.id,
      claimFalsa,
      workerParcialJunos,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("host_identity_pending");
      expect(r.discoveryId).toBeTruthy();
      const discoveryId = r.discoveryId;
      if (discoveryId) {
        const [dr] = await h.admin<{ partial: boolean }[]>`
          select partial from discovery_result where id = ${discoveryId}`;
        expect(dr!.partial).toBe(true);
      }
    }
  });

  it("RouterOS — conectividade ok com descoberta parcial grava partial=true", async () => {
    const [d] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, credential_id)
      values (${org}, ${env}, 'ros-partial', '10.90.0.4', 'mikrotik', 'routeros', ${credencial}) returning id`;

    const r = await validarDispositivo(
      h.app,
      { orgId: org, environmentId: env },
      ator,
      "val-ros-partial",
      d!.id,
      claimFalsa,
      workerParcialRouteros,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.verdict).toBe("host_identity_pending");
      expect(r.discoveryId).toBeTruthy();
      const discoveryId = r.discoveryId;
      if (discoveryId) {
        const [dr] = await h.admin<{ partial: boolean }[]>`
          select partial from discovery_result where id = ${discoveryId}`;
        expect(dr!.partial).toBe(true);
      }
    }
  });
});
