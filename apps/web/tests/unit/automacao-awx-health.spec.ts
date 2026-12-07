import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

import { recordAudit } from "../../lib/audit/writer.js";
import {
  getAwxHealth,
  probeAwxHealth,
  upsertAwxInstance,
} from "../../lib/automacao/awx-health.js";

/** T1021 · Saúde AWX com tx mock (sem Compose/Testcontainers). */
const audit = vi.mocked(recordAudit);
const scope = { orgId: "org-1", environmentId: "env-1" };

function txQue(respostas: (q: string) => unknown): postgres.TransactionSql {
  return ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    return Promise.resolve(respostas(q));
  }) as unknown as postgres.TransactionSql;
}

describe("getAwxHealth / probeAwxHealth", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    audit.mockReset();
    delete process.env.AWX_BASE_URL;
    delete process.env.AWX_TOKEN;
  });

  afterEach(() => {
    process.env = { ...envBackup };
    vi.unstubAllGlobals();
  });

  it("getAwxHealth devolve padrão declarada sem linha no banco", async () => {
    const tx = txQue(() => []);
    await expect(getAwxHealth(tx)).resolves.toEqual({
      status: "declarada",
      version_pin: "netops/awx-lab-api:0.1.0",
      label: "awx-lab",
      last_health_at: null,
    });
  });

  it("getAwxHealth devolve a linha persistida", async () => {
    const row = {
      status: "saudavel" as const,
      version_pin: "netops/awx-lab-api:0.1.0",
      label: "awx-lab",
      last_health_at: new Date("2026-09-01T00:00:00Z"),
    };
    const tx = txQue(() => [row]);
    await expect(getAwxHealth(tx)).resolves.toEqual(row);
  });

  it("probeAwxHealth sem AWX_BASE_URL/TOKEN → indisponivel (fail-closed)", async () => {
    const health = {
      status: "indisponivel" as const,
      version_pin: "netops/awx-lab-api:0.1.0",
      label: "awx-lab",
      last_health_at: new Date(),
    };
    const tx = txQue((q) => {
      if (q.includes("select status") || q.includes("from automation_awx_instance")) {
        return q.includes("insert") || q.includes("on conflict") ? [health] : [];
      }
      if (q.includes("insert into automation_awx_instance")) return [health];
      return [];
    });

    const r = await probeAwxHealth(tx, scope, "u1", "corr-1");
    expect(r.status).toBe("indisponivel");
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.awx.health",
        outcome: "falha",
        params: expect.objectContaining({ status: "indisponivel" }) as Record<string, unknown>,
      }),
    );
    const serializado = JSON.stringify(r);
    expect(serializado).not.toMatch(/Bearer|token|password|AWX_TOKEN/i);
  });

  it("probeAwxHealth com ping ok → saudavel", async () => {
    process.env.AWX_BASE_URL = "https://awx.lab.example";
    process.env.AWX_TOKEN = "token-efemero-teste";
    const health = {
      status: "saudavel" as const,
      version_pin: "netops/awx-lab-api:0.1.0",
      label: "awx-lab",
      last_health_at: new Date(),
    };
    const tx = txQue((q) => {
      if (q.includes("insert into automation_awx_instance")) return [health];
      return [
        {
          status: "declarada",
          version_pin: "netops/awx-lab-api:0.1.0",
          label: "awx-lab",
          last_health_at: null,
        },
      ];
    });

    const r = await probeAwxHealth(tx, scope, "u1", "corr-2", {
      ping: () => Promise.resolve(true),
    });
    expect(r.status).toBe("saudavel");
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ outcome: "sucesso" }),
    );
  });

  it("probeAwxHealth com ping falho → indisponivel", async () => {
    process.env.AWX_BASE_URL = "https://awx.lab.example";
    process.env.AWX_TOKEN = "token-efemero-teste";
    const health = {
      status: "indisponivel" as const,
      version_pin: null,
      label: "awx-lab",
      last_health_at: new Date(),
    };
    const tx = txQue((q) => {
      if (q.includes("insert into automation_awx_instance")) return [health];
      return [
        {
          status: "declarada",
          version_pin: null,
          label: "awx-lab",
          last_health_at: null,
        },
      ];
    });

    const r = await probeAwxHealth(tx, scope, "u1", "corr-3", {
      ping: () => Promise.resolve(false),
    });
    expect(r.status).toBe("indisponivel");
  });

  it("ping HTTP real não devolve o token e trata rede fora como indisponível", async () => {
    process.env.AWX_BASE_URL = "https://awx.lab.example";
    process.env.AWX_TOKEN = "token-efemero-teste";
    const healthOk = {
      status: "saudavel" as const,
      version_pin: "pin",
      label: "awx-lab",
      last_health_at: new Date(),
    };
    const healthDown = { ...healthOk, status: "indisponivel" as const };
    let fetchOk = true;
    const tx = txQue((q) => {
      if (q.includes("insert into automation_awx_instance")) {
        return [fetchOk ? healthOk : healthDown];
      }
      return [{ status: "declarada", version_pin: "pin", label: "awx-lab", last_health_at: null }];
    });

    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer token-efemero-teste");
      if (!fetchOk) return Promise.reject(new TypeError("fetch failed"));
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const ok = await probeAwxHealth(tx, scope, "u1", "corr-fetch");
    expect(ok.status).toBe("saudavel");
    expect(JSON.stringify(ok)).not.toContain("token-efemero-teste");
    expect(JSON.stringify(audit.mock.calls)).not.toContain("token-efemero-teste");

    fetchOk = false;
    const down = await probeAwxHealth(tx, scope, "u1", "corr-fetch-down");
    expect(down.status).toBe("indisponivel");
    vi.unstubAllGlobals();
  });

  it("upsertAwxInstance persiste metadado e audita sem segredo", async () => {
    const row = {
      status: "declarada" as const,
      version_pin: "pin-1",
      label: "lab-a",
      last_health_at: null,
    };
    const tx = txQue(() => [row]);
    const r = await upsertAwxInstance(
      tx,
      scope,
      "u1",
      { label: "lab-a", version_pin: "pin-1" },
      "corr-4",
    );
    expect(r).toEqual(row);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.awx.health",
        outcome: "sucesso",
      }),
    );
    const [, , eventoAuditado] = audit.mock.calls[0] as [unknown, unknown, { params?: unknown }];
    const paramsSerializados = JSON.stringify(eventoAuditado.params ?? {});
    expect(paramsSerializados).not.toMatch(/token|AWX_TOKEN/i);
  });
});
