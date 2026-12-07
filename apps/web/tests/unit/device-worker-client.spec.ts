import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AlvoDispositivo } from "@/lib/devices/types.js";

vi.mock("node:https", () => {
  const request = vi.fn();
  return { request };
});

import { request as httpsRequest } from "node:https";
import {
  CanalDoWorkerError,
  clienteConjuntoNapalm,
  clienteFatosNapalm,
  clienteInterfacesNapalm,
  clienteRotasNapalm,
  clienteValidacaoMtls,
  clienteVizinhosNapalm,
  clienteVlanLivePrecheckMtls,
  parseFatosNapalm,
  parseInterfacesNapalm,
  parseRespostaVlanLivePrecheck,
  parseRotasNapalm,
  parseVizinhosNapalm,
} from "@/lib/devices/worker-client.js";

const mockedRequest = vi.mocked(httpsRequest);

function alvoBase(overrides: Partial<AlvoDispositivo> = {}): AlvoDispositivo {
  return {
    deviceId: "00000000-0000-0000-0000-000000000001",
    platformId: "ios-xe",
    vendorId: "cisco",
    managementAddress: "10.0.0.1",
    managementPort: 22,
    credentialId: "00000000-0000-0000-0000-000000000002",
    credentialVersion: 1,
    authMethod: "ssh_password",
    segredo: { fields: { password: "segredo" }, authMethod: "ssh_password" },
    fixedAddresses: ["10.0.0.1"],
    knownHostFingerprint: null,
    ...overrides,
  };
}

describe("clienteValidacaoMtls", () => {
  let dir: string;
  const envBackup = { ...process.env };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mtls-"));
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

  function mockResposta(status: number, corpo: unknown) {
    mockedRequest.mockImplementation((_opts, cb) => {
      const res = new EventEmitter() as EventEmitter & { statusCode: number };
      res.statusCode = status;
      const req = new EventEmitter() as EventEmitter & {
        end: (b?: string) => void;
        destroy: (e?: Error) => void;
      };
      req.end = () => {
        queueMicrotask(() => {
          (cb as (r: typeof res) => void)(res);
          res.emit("data", Buffer.from(JSON.stringify(corpo)));
          res.emit("end");
        });
      };
      req.destroy = () => undefined;
      return req as never;
    });
  }

  it("recusa sem configuração", async () => {
    delete process.env.WORKER_CHECK_URL;
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 1000 }),
    ).rejects.toMatchObject({ motivo: "worker_nao_configurado" });
  });

  it("recusa quando certificados mTLS ausentes", async () => {
    process.env.MTLS_CERT_DIR = join(dir, "inexistente");
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 1000 }),
    ).rejects.toMatchObject({ motivo: "worker_nao_configurado" });
  });

  it("monta secret https_basic", async () => {
    mockResposta(200, {
      verdict: "success",
      duration_ms: 1,
      sanitized_error: null,
      observed_fingerprint: null,
      observed_fingerprint_kind: null,
      discovery: null,
    });
    await clienteValidacaoMtls({
      claim: "c",
      alvo: alvoBase({
        authMethod: "https_basic",
        segredo: { fields: { username: "u", password: "p" }, authMethod: "https_basic" },
        managementPort: 443,
      }),
      timeoutMs: 500,
    });
    const corpo = mockedRequest.mock.calls[0]?.[0];
    expect(corpo).toBeDefined();
  });

  it("HTTP 409 aceita corpo JSON", async () => {
    mockResposta(409, {
      verdict: "unreachable",
      duration_ms: 3,
      sanitized_error: "timeout",
      observed_fingerprint: null,
      observed_fingerprint_kind: null,
      discovery: null,
    });
    const r = await clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 });
    expect(r.verdict).toBe("unreachable");
  });

  it("JSON inválido no corpo → resposta_invalida", async () => {
    mockedRequest.mockImplementation((_opts, cb) => {
      const res = new EventEmitter() as EventEmitter & { statusCode: number };
      res.statusCode = 200;
      const req = new EventEmitter() as EventEmitter & {
        end: (b?: string) => void;
        destroy: (e?: Error) => void;
      };
      req.end = () => {
        queueMicrotask(() => {
          (cb as (r: typeof res) => void)(res);
          res.emit("data", Buffer.from("{"));
          res.emit("end");
        });
      };
      req.destroy = () => undefined;
      return req as never;
    });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });

  it("timeout da requisição → canal_indisponivel", async () => {
    mockedRequest.mockImplementation(() => {
      const req = new EventEmitter() as EventEmitter & {
        end: () => void;
        destroy: (e?: Error) => void;
      };
      req.end = () => {
        queueMicrotask(() => {
          req.emit("timeout");
          req.destroy(new CanalDoWorkerError("canal_indisponivel"));
        });
      };
      req.destroy = (e?: Error) => {
        if (e) req.emit("error", e);
      };
      return req as never;
    });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "canal_indisponivel" });
  });

  it("erro de socket genérico → canal_indisponivel", async () => {
    mockedRequest.mockImplementation(() => {
      const req = new EventEmitter() as EventEmitter & { end: () => void };
      req.end = () => queueMicrotask(() => req.emit("error", new Error("econnreset")));
      return req as never;
    });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "canal_indisponivel" });
  });

  it("status HTTP inesperado → resposta_invalida", async () => {
    mockResposta(502, { detail: "bad gateway" });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });

  it("parseia sucesso com descoberta", async () => {
    mockResposta(200, {
      verdict: "success",
      duration_ms: 12,
      sanitized_error: null,
      observed_fingerprint: "fp",
      observed_fingerprint_kind: "ssh",
      discovery: {
        reported_hostname: "sw1",
        reported_vendor: "cisco",
        reported_model: null,
        os_version: "17",
        serial_number: "S1",
        uptime_seconds: 1,
        interface_count: 2,
        partial: false,
        raw_redacted: "x",
      },
    });
    const r = await clienteValidacaoMtls({
      claim: "claim",
      alvo: alvoBase(),
      timeoutMs: 1000,
    });
    expect(r.verdict).toBe("success");
    expect(r.discovery?.reportedHostname).toBe("sw1");
  });

  it("trata 503 como job_store_unavailable", async () => {
    mockResposta(503, { detail: "down" });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toBeInstanceOf(CanalDoWorkerError);
  });

  it("trata 401 como identidade_recusada", async () => {
    mockResposta(401, {});
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "identidade_recusada" });
  });

  it("monta secret de api_token", async () => {
    mockResposta(200, {
      verdict: "auth_failure",
      duration_ms: 1,
      sanitized_error: null,
      observed_fingerprint: null,
      observed_fingerprint_kind: null,
      discovery: null,
    });
    await clienteValidacaoMtls({
      claim: "c",
      alvo: alvoBase({
        authMethod: "api_token",
        segredo: { fields: { token: "tok" }, authMethod: "api_token" },
      }),
      timeoutMs: 500,
    });
    expect(mockedRequest).toHaveBeenCalled();
  });

  it("monta secret de ssh_key", async () => {
    mockResposta(200, {
      verdict: "success",
      duration_ms: 1,
      sanitized_error: null,
      observed_fingerprint: null,
      observed_fingerprint_kind: null,
      discovery: null,
    });
    const r = await clienteValidacaoMtls({
      claim: "c",
      alvo: alvoBase({
        authMethod: "ssh_key",
        segredo: { fields: { private_key: "-----KEY-----" }, authMethod: "ssh_key" },
      }),
      timeoutMs: 500,
      incluirDescoberta: false,
    });
    expect(r.verdict).toBe("success");
  });

  it("recusa corpo inválido", async () => {
    mockResposta(200, { foo: 1 });
    await expect(
      clienteValidacaoMtls({ claim: "c", alvo: alvoBase(), timeoutMs: 500 }),
    ).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });
});

describe("parseRespostaVlanLivePrecheck", () => {
  it("mapeia sucesso com summary", () => {
    const r = parseRespostaVlanLivePrecheck({
      ok: true,
      phase: "pre",
      summary: { bridge: "br-vlan", vlan_id: 10, bridge_present: true },
      duration_ms: 42,
    });
    expect(r).toEqual({
      ok: true,
      phase: "pre",
      summary: { bridge: "br-vlan", vlan_id: 10, bridge_present: true },
    });
  });

  it("mapeia falha de domínio com codigo", () => {
    expect(
      parseRespostaVlanLivePrecheck({
        ok: false,
        codigo: "bridge_ausente",
        phase: "pre",
        summary: {},
        duration_ms: 1,
      }),
    ).toEqual({ ok: false, codigo: "bridge_ausente" });
  });

  it("recusa ok:false sem codigo", () => {
    expect(() =>
      parseRespostaVlanLivePrecheck({
        ok: false,
        phase: "post",
        summary: {},
        duration_ms: 1,
      }),
    ).toThrow(CanalDoWorkerError);
  });
});

describe("clienteVlanLivePrecheckMtls", () => {
  let dir: string;
  const envBackup = { ...process.env };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mtls-vlan-"));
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

  function mockResposta(status: number, corpo: unknown) {
    mockedRequest.mockImplementation((_opts, cb) => {
      const res = new EventEmitter() as EventEmitter & { statusCode: number };
      res.statusCode = status;
      const req = new EventEmitter() as EventEmitter & {
        end: (b?: string) => void;
        destroy: (e?: Error) => void;
      };
      req.end = () => {
        queueMicrotask(() => {
          (cb as (r: typeof res) => void)(res);
          res.emit("data", Buffer.from(JSON.stringify(corpo)));
          res.emit("end");
        });
      };
      req.destroy = () => undefined;
      return req as never;
    });
  }

  const entradaBase = {
    claim: "claim-vlan",
    deviceId: "00000000-0000-0000-0000-000000000099",
    address: "192.168.88.1",
    port: 443,
    authMethod: "https_basic" as const,
    secret: { username: "u", password: "p" },
    knownHostFingerprint: null as string | null,
    phase: "pre" as const,
    params: { bridge: "br-test", vlan_id: 20 },
    timeoutMs: 8000,
  };

  it("POST /v3/routeros/vlan-live-precheck e parseia sucesso", async () => {
    mockResposta(200, {
      ok: true,
      phase: "pre",
      summary: { bridge: "br-test", vlan_id: 20, host_identity_ok: true },
      duration_ms: 100,
    });
    const r = await clienteVlanLivePrecheckMtls(entradaBase);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.summary.vlan_id).toBe(20);
    }
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/v3/routeros/vlan-live-precheck", method: "POST" }),
      expect.any(Function),
    );
  });

  it("HTTP 200 com ok:false devolve falha de domínio", async () => {
    mockResposta(200, {
      ok: false,
      codigo: "vlan_nao_encontrada",
      phase: "pre",
      summary: {},
      duration_ms: 50,
    });
    const r = await clienteVlanLivePrecheckMtls(entradaBase);
    expect(r).toEqual({ ok: false, codigo: "vlan_nao_encontrada" });
  });

  it("HTTP 403 lança identidade_recusada", async () => {
    mockResposta(403, { detail: "forbidden" });
    await expect(clienteVlanLivePrecheckMtls(entradaBase)).rejects.toMatchObject({
      motivo: "identidade_recusada",
    });
  });
});

describe("parseRespostaVlanLivePrecheck · bordas", () => {
  it("recusa ok não booleano", () => {
    expect(() => parseRespostaVlanLivePrecheck({ ok: "yes", phase: "pre" })).toThrow(CanalDoWorkerError);
  });

  it("recusa phase inválida", () => {
    expect(() =>
      parseRespostaVlanLivePrecheck({ ok: true, phase: "meio", summary: { bridge: "b", vlan_id: 1 } }),
    ).toThrow(CanalDoWorkerError);
  });

  it("recusa summary sem bridge ou vlan_id", () => {
    expect(() =>
      parseRespostaVlanLivePrecheck({ ok: true, phase: "post", summary: { vlan_id: 1 } }),
    ).toThrow(CanalDoWorkerError);
  });

  it("preenche campos opcionais do summary", () => {
    const r = parseRespostaVlanLivePrecheck({
      ok: true,
      phase: "post",
      summary: {
        bridge: "br",
        vlan_id: 5,
        bridge_present: false,
        vlan_entry_count: 2,
        host_identity_ok: true,
      },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.summary.vlan_entry_count).toBe(2);
      expect(r.summary.host_identity_ok).toBe(true);
    }
  });
});


describe("parseFatosNapalm", () => {
  it("mapeia sucesso com campos textuais", () => {
    const r = parseFatosNapalm({
      outcome: "sucesso",
      duration_ms: 100,
      driver: "ios",
      hostname: "sw1",
      fqdn: "sw1.lab",
      vendor: "cisco",
      model: "C9300",
      serial_number: "SN1",
      os_version: "17.6",
      uptime_seconds: 3600,
      interface_names: ["Gi1/0/1", 42, "Lo0"],
      sanitized_error: "",
    });
    expect(r.outcome).toBe("sucesso");
    expect(r.interfaceNames).toEqual(["Gi1/0/1", "Lo0"]);
    expect(r.sanitizedError).toBeNull();
  });

  it("recusa outcome inválido", () => {
    expect(() => parseFatosNapalm({ outcome: "parcial", duration_ms: 1 })).toThrow(CanalDoWorkerError);
  });

  it("recusa duration_ms ausente", () => {
    expect(() => parseFatosNapalm({ outcome: "falha" })).toThrow(CanalDoWorkerError);
  });
});

describe("parseInterfacesNapalm", () => {
  it("filtra entradas inválidas e mapeia campos", () => {
    const r = parseInterfacesNapalm({
      outcome: "sucesso",
      duration_ms: 50,
      source: "get_interfaces",
      driver: "ios",
      interfaces: [
        { name: "Gi1/0/1", is_up: true, is_enabled: true, description: "uplink", speed: 1000, mtu: 1500 },
        { name: "" },
        null,
        { foo: 1 },
      ],
    });
    expect(r.interfaces).toHaveLength(1);
    expect(r.interfaces[0]!.speed).toBe(1000);
  });

  it("recusa source divergente", () => {
    expect(() =>
      parseInterfacesNapalm({ outcome: "sucesso", duration_ms: 1, source: "get_facts", interfaces: [] }),
    ).toThrow(CanalDoWorkerError);
  });
});

describe("parseRotasNapalm e parseVizinhosNapalm", () => {
  it("parseRotasNapalm aceita capacidade_nao_suportada", () => {
    const r = parseRotasNapalm({
      outcome: "capacidade_nao_suportada",
      duration_ms: 2,
      source: "get_route_to",
      routes: [{ p: "10.0.0.0/8" }],
    });
    expect(r.outcome).toBe("capacidade_nao_suportada");
    expect(r.routes).toHaveLength(1);
  });

  it("parseVizinhosNapalm ignora itens não-objeto", () => {
    const r = parseVizinhosNapalm({
      outcome: "falha",
      duration_ms: 1,
      source: "get_bgp_neighbors",
      neighbors: [null, "x", { peer: "10.1.1.1" }],
      sanitized_error: "erro",
    });
    expect(r.neighbors).toHaveLength(1);
    expect(r.sanitizedError).toBe("erro");
  });

  it("outcome desconhecido lança", () => {
    expect(() =>
      parseRotasNapalm({ outcome: "desconhecido", duration_ms: 1, source: "get_route_to", routes: [] }),
    ).toThrow(CanalDoWorkerError);
  });
});

describe("clientes NAPALM mTLS", () => {
  let dir: string;
  const envBackup = { ...process.env };
  const claim = "claim-napalm";
  const entrada = () => ({ claim, alvo: alvoBase(), timeoutMs: 3000 });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mtls-napalm-"));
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

  function mockRespostaNapalm(status: number, corpo: unknown) {
    mockedRequest.mockImplementation((_opts, cb) => {
      const res = new EventEmitter() as EventEmitter & { statusCode: number };
      res.statusCode = status;
      const req = new EventEmitter() as EventEmitter & {
        end: (b?: string) => void;
        destroy: (e?: Error) => void;
      };
      req.end = () => {
        queueMicrotask(() => {
          (cb as (r: typeof res) => void)(res);
          res.emit("data", Buffer.from(JSON.stringify(corpo)));
          res.emit("end");
        });
      };
      req.destroy = () => undefined;
      return req as never;
    });
  }

  it("clienteFatosNapalm POST /v3/napalm-facts", async () => {
    mockRespostaNapalm(200, {
      outcome: "sucesso",
      duration_ms: 80,
      hostname: "r1",
      interface_names: ["eth0"],
    });
    const r = await clienteFatosNapalm(entrada());
    expect(r.hostname).toBe("r1");
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/v3/napalm-facts" }),
      expect.any(Function),
    );
  });

  it("clienteInterfacesNapalm", async () => {
    mockRespostaNapalm(200, {
      outcome: "sucesso",
      duration_ms: 10,
      source: "get_interfaces",
      interfaces: [{ name: "eth0", is_up: true }],
    });
    const r = await clienteInterfacesNapalm(entrada());
    expect(r.interfaces[0]!.name).toBe("eth0");
  });

  it("clienteRotasNapalm envia prefixo", async () => {
    mockRespostaNapalm(200, {
      outcome: "sucesso",
      duration_ms: 5,
      source: "get_route_to",
      routes: [],
    });
    await clienteRotasNapalm({ ...entrada(), prefixo: "10.0.0.0/8" });
    expect(mockedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/v3/napalm-routes" }),
      expect.any(Function),
    );
  });

  it("clienteVizinhosNapalm", async () => {
    mockRespostaNapalm(200, {
      outcome: "sucesso",
      duration_ms: 5,
      source: "get_bgp_neighbors",
      neighbors: [],
    });
    const r = await clienteVizinhosNapalm(entrada());
    expect(r.source).toBe("get_bgp_neighbors");
  });

  it("clienteConjuntoNapalm mapeia array com facts", async () => {
    mockRespostaNapalm(200, [
      {
        device_id: "00000000-0000-0000-0000-000000000001",
        outcome: "sucesso",
        source: "get_facts",
        driver: "ios",
        routes: [],
        neighbors: [],
        interfaces: [],
        facts: { hostname: "core", interface_names: ["Lo0"] },
      },
      {
        device_id: "00000000-0000-0000-0000-000000000002",
        outcome: "capacidade_nao_suportada",
        source: "get_facts",
        driver: null,
        routes: [],
        neighbors: [],
        interfaces: [],
        facts: null,
      },
    ]);
    const r = await clienteConjuntoNapalm({
      claim,
      getter: "facts",
      prefixo: "",
      alvos: [alvoBase(), alvoBase({ deviceId: "00000000-0000-0000-0000-000000000002" })],
      timeoutMs: 4000,
    });
    expect(r).toHaveLength(2);
    expect(r[0]!.facts?.hostname).toBe("core");
    expect(r[1]!.outcome).toBe("capacidade_nao_suportada");
    expect(r[1]!.facts).toBeNull();
  });

  it("clienteConjuntoNapalm recusa corpo não-array", async () => {
    mockRespostaNapalm(200, { foo: 1 });
    await expect(
      clienteConjuntoNapalm({
        claim,
        getter: "interfaces",
        prefixo: "",
        alvos: [alvoBase()],
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ motivo: "resposta_invalida" });
  });
});
