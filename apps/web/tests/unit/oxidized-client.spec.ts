import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("node:https", () => {
  const request = vi.fn();
  return { request };
});

import { request as httpsRequest } from "node:https";
import { clienteLeituraOxidized } from "@/lib/connectors/oxidized-client.js";

const mockedRequest = vi.mocked(httpsRequest);

const entradaBase = {
  claim: "claim-efemera",
  baseUrl: "https://oxidized.lab.test",
  segredo: { valor: "token-efemero", authMethod: "api_token" as const },
  timeoutMs: 3000,
  nodeName: "sw-core",
  nodeGroup: "sede",
  oidA: "a1b2c3d",
  oidB: "e4f5g6h",
  oidView: null as string | null,
};

describe("clienteLeituraOxidized", () => {
  let dir: string;
  const envBackup = { ...process.env };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "oxidized-mtls-"));
    writeFileSync(join(dir, "app.crt"), "cert");
    writeFileSync(join(dir, "app.key"), "key");
    writeFileSync(join(dir, "ca.crt"), "ca");
    process.env.WORKER_CHECK_URL = "https://worker:8443";
    process.env.MTLS_CERT_DIR = dir;
    mockedRequest.mockReset();
  });

  afterEach(() => {
    process.env = { ...envBackup };
    rmSync(dir, { recursive: true, force: true });
  });

  function mockResposta(status: number, corpo: string) {
    mockedRequest.mockImplementation((_opts, cb) => {
      const res = new EventEmitter() as EventEmitter & { statusCode: number };
      res.statusCode = status;
      const req = new EventEmitter() as EventEmitter & {
        end: (b?: string) => void;
        on: EventEmitter["on"];
      };
      req.end = () => {
        queueMicrotask(() => {
          (cb as (r: typeof res) => void)(res);
          res.emit("data", Buffer.from(corpo));
          res.emit("end");
        });
      };
      return req as never;
    });
  }

  it("recusa sem WORKER_CHECK_URL ou MTLS_CERT_DIR", async () => {
    delete process.env.WORKER_CHECK_URL;
    await expect(clienteLeituraOxidized(entradaBase)).rejects.toMatchObject({
      motivo: "worker_nao_configurado",
    });
    process.env.WORKER_CHECK_URL = "https://worker:8443";
    delete process.env.MTLS_CERT_DIR;
    await expect(clienteLeituraOxidized(entradaBase)).rejects.toMatchObject({
      motivo: "worker_nao_configurado",
    });
  });

  it("parseia JSON de sucesso e normaliza arrays", async () => {
    mockResposta(
      200,
      JSON.stringify({
        state: "ok",
        status: "success",
        time: "2026-01-01T00:00:00Z",
        history: "full",
        versions: [{ oid: "abc1234", date: "2026-01-01" }, { oid: null }],
        added: ["line-a", 99],
        removed: ["line-b"],
        lines: ["diff"],
        masking_incomplete: true,
        sanitized_error: "parcial",
      }),
    );
    const r = await clienteLeituraOxidized(entradaBase);
    expect(r.state).toBe("ok");
    expect(r.history).toBe("full");
    expect(r.versions).toEqual([{ oid: "abc1234", date: "2026-01-01" }]);
    expect(r.added).toEqual(["line-a"]);
    expect(r.removed).toEqual(["line-b"]);
    expect(r.lines).toEqual(["diff"]);
    expect(r.maskingIncomplete).toBe(true);
    expect(r.sanitizedError).toBe("parcial");
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/v2/oxidized-leitura", method: "POST" }),
      expect.any(Function),
    );
  });

  it("HTTP ≠ 200 → resposta_invalida", async () => {
    mockResposta(503, "{}");
    await expect(clienteLeituraOxidized(entradaBase)).rejects.toMatchObject({
      motivo: "resposta_invalida",
    });
  });

  it("corpo não-JSON → resposta_invalida", async () => {
    mockResposta(200, "nao-json");
    await expect(clienteLeituraOxidized(entradaBase)).rejects.toMatchObject({
      motivo: "resposta_invalida",
    });
  });

  it("erro de socket → canal_indisponivel", async () => {
    mockedRequest.mockImplementation(() => {
      const req = new EventEmitter() as EventEmitter & { end: () => void };
      req.end = () => {
        queueMicrotask(() => req.emit("error", new Error("econnrefused")));
      };
      return req as never;
    });
    await expect(clienteLeituraOxidized(entradaBase)).rejects.toMatchObject({
      motivo: "canal_indisponivel",
    });
  });
});