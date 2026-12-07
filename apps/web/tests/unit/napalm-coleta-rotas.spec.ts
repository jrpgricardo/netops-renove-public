import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { CanalDoWorkerError } from "@/lib/devices/worker-client.js";

vi.mock("@/lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/scope/context.js", () => ({
  withScope: async (
    _sql: postgres.Sql,
    _escopo: unknown,
    fn: (tx: postgres.TransactionSql) => Promise<unknown>,
  ) => fn(txMockGlobal),
}));
vi.mock("@/lib/devices/secret-bridge.js", () => ({
  resolverSegredoParaValidacao: vi.fn(),
}));
vi.mock("@/lib/devices/napalm-facts.js", () => ({
  prepararColeta: vi.fn(),
  persistirFatosNapalm: vi.fn(),
  persistirInterfacesNapalm: vi.fn(),
}));

import {
  prepararColeta,
  persistirFatosNapalm,
  persistirInterfacesNapalm,
} from "@/lib/devices/napalm-facts.js";
import {
  coletarConjuntoNapalm,
  coletarRotasNapalm,
  coletarVizinhosNapalm,
  lerUltimasRotas,
  lerUltimosVizinhos,
} from "@/lib/devices/napalm-coleta.js";

const preparar = vi.mocked(prepararColeta);
const persistirFatos = vi.mocked(persistirFatosNapalm);
const persistirIfaces = vi.mocked(persistirInterfacesNapalm);

const escopo = { orgId: "org-1", environmentId: "env-1" };
const ator = { userId: "u-1", principal: { role: "gestor" as const, unitRestriction: [] as const } };
const deviceId = "00000000-0000-0000-0000-000000000001";
const alvo = { credentialVersion: 1 };

let txMockGlobal: postgres.TransactionSql;

function sqlBegin(): postgres.Sql {
  return {
    begin: async (fn: (tx: postgres.TransactionSql) => Promise<unknown>) => fn(txMockGlobal),
  } as postgres.Sql;
}

function txRotas(linha: Record<string, unknown>): postgres.TransactionSql {
  const fn = ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("insert into device_napalm_routes")) {
      return Promise.resolve([{ ...linha, payload: linha.routes ?? [], source: "get_route_to" }]);
    }
    if (q.includes("device_napalm_routes") && q.includes("select")) {
      return Promise.resolve([{ ...linha, payload: linha.routes ?? [] }]);
    }
    if (q.includes("insert into device_napalm_neighbors")) {
      return Promise.resolve([{ ...linha, payload: linha.neighbors ?? [], source: "get_bgp_neighbors" }]);
    }
    if (q.includes("device_napalm_neighbors") && q.includes("select")) {
      return Promise.resolve([{ ...linha, payload: linha.neighbors ?? [] }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  (fn as unknown as { json: (v: unknown) => unknown }).json = (v: unknown) => v;
  return fn;
}

describe("napalm-coleta", () => {
  beforeEach(() => {
    preparar.mockReset();
    const collected = new Date("2026-01-15T00:00:00Z");
    txMockGlobal = txRotas({
      outcome: "sucesso",
      driver: "ios",
      routes: [{ prefix: "10.0.0.0/8" }],
      neighbors: [{ peer: "10.1.1.1" }],
      sanitized_error: null,
      collected_at: collected,
    });
  });

  it("coletarRotasNapalm recusa prefixo inválido", async () => {
    preparar.mockResolvedValue({ recusado: false, alvo: alvo as never });
    txMockGlobal = txRotas({
      outcome: "capacidade_nao_suportada",
      driver: null,
      routes: [],
      sanitized_error: "capacidade_nao_suportada",
      collected_at: new Date(),
    });
    const r = await coletarRotasNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      deviceId,
      "prefixo-ruim",
      vi.fn(),
    );
    expect(r).toMatchObject({
      outcome: "capacidade_nao_suportada",
      sanitizedError: "capacidade_nao_suportada",
    });
  });

  it("coletarRotasNapalm com cliente injetado", async () => {
    preparar.mockResolvedValue({ recusado: false, alvo: alvo as never });
    const r = await coletarRotasNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      deviceId,
      "10.0.0.0/8",
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockResolvedValue({
        outcome: "sucesso",
        durationMs: 1,
        sanitizedError: null,
        driver: "ios",
        source: "get_route_to",
        routes: [{ prefix: "10.0.0.0/8" }],
      }),
    );
    expect(r).toMatchObject({ outcome: "sucesso", routes: [{ prefix: "10.0.0.0/8" }] });
  });

  it("coletarVizinhosNapalm trata canal indisponível", async () => {
    preparar.mockResolvedValue({ recusado: false, alvo: alvo as never });
    txMockGlobal = txRotas({
      outcome: "falha",
      driver: null,
      neighbors: [],
      sanitized_error: "coleta_indisponivel",
      collected_at: new Date(),
    });
    const r = await coletarVizinhosNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      deviceId,
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockRejectedValue(new CanalDoWorkerError("canal_indisponivel")),
    );
    expect(r).toMatchObject({ outcome: "falha", sanitizedError: "coleta_indisponivel" });
  });

  it("coletarConjuntoNapalm limita tamanho e agrega falha de worker", async () => {
    expect(
      await coletarConjuntoNapalm(
        sqlBegin(),
        escopo,
        ator,
        "c",
        [],
        "facts",
        "",
        vi.fn(),
      ),
    ).toEqual({ recusado: true, motivo: "limite_excedido" });

    preparar.mockResolvedValue({ recusado: false, alvo: alvo as never });
    const linhas = await coletarConjuntoNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      [deviceId],
      "facts",
      "",
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockRejectedValue(new CanalDoWorkerError("canal_indisponivel")),
    );
    expect(linhas).toEqual([
      expect.objectContaining({
        deviceId,
        outcome: "falha",
        sanitizedError: "coleta_indisponivel",
      }),
    ]);
  });

  it("coletarConjuntoNapalm grava facts, interfaces e rotas", async () => {
    preparar.mockResolvedValue({ recusado: false, alvo: alvo as never });
    persistirFatos.mockResolvedValue({
      outcome: "sucesso",
      driver: "ios",
      hostname: "r1",
      fqdn: null,
      vendor: null,
      model: null,
      serialNumber: null,
      osVersion: null,
      uptimeSeconds: null,
      interfaceNames: [],
      sanitizedError: null,
      collectedAt: "2026-01-01T00:00:00Z",
    });
    persistirIfaces.mockResolvedValue({
      outcome: "sucesso",
      driver: "ios",
      source: "get_interfaces",
      interfaces: [],
      sanitizedError: null,
      collectedAt: "2026-01-02T00:00:00Z",
    });
  const collected = new Date("2026-01-03T00:00:00Z");
    txMockGlobal = txRotas({
      outcome: "sucesso",
      driver: "ios",
      routes: [{ dest: "10/8" }],
      sanitized_error: null,
      collected_at: collected,
    });
    const linhas = await coletarConjuntoNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      [deviceId, "00000000-0000-0000-0000-000000000002"],
      "facts",
      "",
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockResolvedValue([
        {
          deviceId,
          outcome: "sucesso",
          driver: "ios",
          source: "get_facts",
          sanitizedError: null,
          facts: { outcome: "sucesso", hostname: "r1", driver: "ios" },
        },
        {
          deviceId: "00000000-0000-0000-0000-000000000002",
          outcome: "sucesso",
          driver: "ios",
          source: "get_interfaces",
          sanitizedError: null,
          interfaces: [],
        },
        {
          deviceId,
          outcome: "sucesso",
          driver: "ios",
          source: "get_route_to",
          sanitizedError: null,
          routes: [{ dest: "10/8" }],
        },
        {
          deviceId,
          outcome: "falha",
          driver: null,
          source: "desconhecido",
          sanitizedError: "x",
        },
      ]),
    );
    expect(Array.isArray(linhas) && linhas.length).toBeGreaterThanOrEqual(3);
    expect(persistirFatos).toHaveBeenCalled();
    expect(persistirIfaces).toHaveBeenCalled();
  });

  it("lerUltimasRotas e lerUltimosVizinhos", async () => {
    const quando = new Date("2026-02-01T00:00:00Z");
    const tx = txRotas({
      outcome: "sucesso",
      driver: "ios",
      routes: [{ p: 1 }],
      neighbors: [{ n: 1 }],
      sanitized_error: null,
      collected_at: quando,
    });
    const rotas = await lerUltimasRotas(tx, deviceId);
    expect(rotas?.routes).toEqual([{ p: 1 }]);
    const viz = await lerUltimosVizinhos(tx, deviceId);
    expect(viz?.neighbors).toEqual([{ n: 1 }]);
  });
});