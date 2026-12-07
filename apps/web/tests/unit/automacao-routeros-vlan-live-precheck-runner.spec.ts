import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("@/lib/devices/secret-bridge.js", () => ({
  resolverSegredoParaValidacao: vi.fn(),
}));
vi.mock("@/lib/identity/claim.js", () => ({
  emitirClaim: vi.fn(),
  ClaimError: class ClaimError extends Error {
    constructor(
      message: string,
      readonly codigo: string,
    ) {
      super(message);
      this.name = "ClaimError";
    }
  },
}));
vi.mock("@/lib/identity/transit.js", () => ({
  transitFromEnv: vi.fn(() => ({})),
}));
vi.mock("@/lib/devices/worker-client.js", () => ({
  CanalDoWorkerError: class CanalDoWorkerError extends Error {
    constructor(readonly motivo: string) {
      super(motivo);
      this.name = "CanalDoWorkerError";
    }
  },
  clienteVlanLivePrecheckMtls: vi.fn(),
}));

import { resolverSegredoParaValidacao } from "@/lib/devices/secret-bridge.js";
import { emitirClaim } from "@/lib/identity/claim.js";
import {
  CanalDoWorkerError,
  clienteVlanLivePrecheckMtls,
} from "@/lib/devices/worker-client.js";
import { criarLivePrecheckRunner } from "@/lib/automacao/routeros-vlan-live-precheck-runner.js";

const bridge = vi.mocked(resolverSegredoParaValidacao);
const claim = vi.mocked(emitirClaim);
const cliente = vi.mocked(clienteVlanLivePrecheckMtls);

const escopo = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "u-1",
  principal: { role: "engenheiro" as const, unitRestriction: [] as const },
};

const alvoHttps = {
  deviceId: "dev-1",
  platformId: "plat-ros",
  vendorId: "vnd",
  managementAddress: "192.0.2.10",
  managementPort: 443,
  credentialId: "cred-1",
  credentialVersion: 3,
  authMethod: "https_basic" as const,
  segredo: {
    authMethod: "https_basic" as const,
    fields: { username: "admin", password: "secret" },
  },
  fixedAddresses: ["192.0.2.10"],
  knownHostFingerprint: null,
};

const txStub = (() => {
  const fn = vi.fn(() => Promise.resolve([{ ms: 8000 }]));
  return fn as unknown as postgres.TransactionSql;
})();

function runnerDeps() {
  return {
    tx: txStub,
    escopo,
    ator,
    correlationId: "corr-1",
  };
}

const entrada = {
  deviceId: "dev-1",
  phase: "pre" as const,
  params: { bridge: "bridge", vlan_id: 3001, state: "present" },
};

describe("criarLivePrecheckRunner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLAIM_AUDIENCE = "worker-aud";
    bridge.mockResolvedValue({ ok: true, alvo: alvoHttps });
    claim.mockResolvedValue("jwt-claim");
    cliente.mockResolvedValue({
      ok: true,
      phase: "pre",
      summary: { bridge: "bridge", vlan_id: 3001 },
    });
  });

  it("sucesso → ok true", async () => {
    const run = criarLivePrecheckRunner(runnerDeps());
    const r = await run(entrada);
    expect(r).toMatchObject({ ok: true, phase: "pre" });
    expect(cliente).toHaveBeenCalledWith(
      expect.objectContaining({
        claim: "jwt-claim",
        authMethod: "https_basic",
        secret: { username: "admin", password: "secret" },
        phase: "pre",
      }),
    );
  });

  it("CanalDoWorkerError → routeros_acesso_admin_falhou", async () => {
    cliente.mockRejectedValue(new CanalDoWorkerError("canal_indisponivel"));
    const run = criarLivePrecheckRunner(runnerDeps());
    const r = await run(entrada);
    expect(r).toEqual({ ok: false, codigo: "routeros_acesso_admin_falhou" });
  });

  it("bridge deny → routeros_acesso_admin_falhou", async () => {
    bridge.mockResolvedValue({ ok: false, motivo: "sem_permissao" });
    const run = criarLivePrecheckRunner(runnerDeps());
    const r = await run(entrada);
    expect(r).toEqual({ ok: false, codigo: "routeros_acesso_admin_falhou" });
    expect(claim).not.toHaveBeenCalled();
  });

  it("CLAIM_AUDIENCE ausente → routeros_acesso_admin_falhou", async () => {
    delete process.env.CLAIM_AUDIENCE;
    const run = criarLivePrecheckRunner(runnerDeps());
    const r = await run(entrada);
    expect(r).toEqual({ ok: false, codigo: "routeros_acesso_admin_falhou" });
    expect(bridge).not.toHaveBeenCalled();
  });

  it("worker retorna conflito → codigo preservado", async () => {
    cliente.mockResolvedValue({ ok: false, codigo: "routeros_vlan_conflito" });
    const run = criarLivePrecheckRunner(runnerDeps());
    const r = await run(entrada);
    expect(r).toEqual({ ok: false, codigo: "routeros_vlan_conflito" });
  });
});
