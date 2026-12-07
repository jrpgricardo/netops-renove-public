import { describe, it, expect, vi, beforeEach } from "vitest";
import type postgres from "postgres";
import { CanalDoWorkerError } from "@/lib/connectors/worker-client.js";

vi.mock("@/lib/devices/oxidized-vinculo.js", () => ({
  buscarVinculo: vi.fn(),
}));
vi.mock("@/lib/connectors/secret-bridge.js", () => ({
  resolverSegredoParaLeituraOxidized: vi.fn(),
}));

import { buscarVinculo } from "@/lib/devices/oxidized-vinculo.js";
import { resolverSegredoParaLeituraOxidized } from "@/lib/connectors/secret-bridge.js";
import { lerOxidizedDoDispositivo } from "@/lib/devices/oxidized-leitura.js";

const vinculo = vi.mocked(buscarVinculo);
const segredo = vi.mocked(resolverSegredoParaLeituraOxidized);

const escopo = { orgId: "org-1", environmentId: "env-1" };
const ator = { userId: "u-1", principal: { role: "gestor" as const, unitRestriction: [] as const } };
const deviceId = "00000000-0000-0000-0000-000000000001";

function sqlMock(): postgres.Sql {
  const tx = vi.fn().mockResolvedValue(undefined);
  return {
    begin: vi.fn(async (fn: (t: postgres.TransactionSql) => Promise<unknown>) => fn(tx as never)),
  } as unknown as postgres.Sql;
}

describe("lerOxidizedDoDispositivo · validação de versão", () => {
  beforeEach(() => {
    vinculo.mockReset();
    segredo.mockReset();
  });
  it("rejeita combinações inválidas de oid", async () => {
    const base = {
      sql: sqlMock(),
      escopo,
      ator,
      correlationId: "c",
      deviceId,
      emitirClaim: vi.fn(),
      cliente: vi.fn(),
    };
    expect(
      await lerOxidizedDoDispositivo(
        base.sql,
        base.escopo,
        base.ator,
        base.correlationId,
        base.deviceId,
        "abc1234",
        null,
        null,
        base.emitirClaim,
        base.cliente,
      ),
    ).toEqual({ recusado: true, motivo: "versao_invalida" });

    expect(
      await lerOxidizedDoDispositivo(
        base.sql,
        base.escopo,
        base.ator,
        base.correlationId,
        base.deviceId,
        "not-oid",
        "also-bad",
        null,
        base.emitirClaim,
        base.cliente,
      ),
    ).toEqual({ recusado: true, motivo: "versao_invalida" });

    expect(
      await lerOxidizedDoDispositivo(
        base.sql,
        base.escopo,
        base.ator,
        base.correlationId,
        base.deviceId,
        "abc1234",
        "def5678",
        "view1",
        base.emitirClaim,
        base.cliente,
      ),
    ).toEqual({ recusado: true, motivo: "versao_invalida" });
  });

  it("recusa vínculo ou segredo na transação", async () => {
    vinculo.mockResolvedValue(null);
    expect(
      await lerOxidizedDoDispositivo(
        sqlMock(),
        escopo,
        ator,
        "c",
        deviceId,
        "abcdef1",
        "abcdef2",
        null,
        vi.fn(),
        vi.fn(),
      ),
    ).toEqual({ recusado: true, motivo: "vinculo_ausente" });

    vinculo.mockResolvedValue({
      deviceId,
      connectorId: "conn-1",
      nodeName: "sw",
      nodeGroup: null,
    });
    segredo.mockResolvedValue({ ok: false, motivo: "sem_permissao" });
    expect(
      await lerOxidizedDoDispositivo(
        sqlMock(),
        escopo,
        ator,
        "c",
        deviceId,
        "abcdef1",
        "abcdef2",
        null,
        vi.fn(),
        vi.fn(),
      ),
    ).toEqual({ recusado: true, motivo: "sem_permissao" });
  });

  it("aplica máscara e classificação no diff", async () => {
    vinculo.mockResolvedValue({
      deviceId,
      connectorId: "conn-1",
      nodeName: "sw",
      nodeGroup: "lab",
    });
    segredo.mockResolvedValue({
      ok: true,
      alvo: {
        connectorId: "conn-1",
        kind: "oxidized",
        credentialId: "cred-1",
        baseUrl: "https://ox.test",
        segredo: { valor: "tok", authMethod: "api_token" },
        timeoutMs: 1000,
      },
    });
    const cliente = vi.fn().mockResolvedValue({
      state: "ok",
      status: null,
      time: null,
      history: "x",
      versions: [],
      added: ["interface Gi0/1", "[linha sensível omitida]"],
      removed: [],
      lines: [],
      maskingIncomplete: false,
      sanitizedError: null,
    });
    const r = await lerOxidizedDoDispositivo(
      sqlMock(),
      escopo,
      ator,
      "c",
      deviceId,
      "abcdef1",
      "abcdef2",
      null,
      vi.fn().mockResolvedValue("claim"),
      cliente,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.added).toEqual(["interface Gi0/1"]);
      expect(r.classification).toBeDefined();
    }
  });

  it("CanalDoWorkerError vira resposta indisponível sanitizada", async () => {
    vinculo.mockResolvedValue({
      deviceId,
      connectorId: "conn-1",
      nodeName: "sw",
      nodeGroup: null,
    });
    segredo.mockResolvedValue({
      ok: true,
      alvo: {
        connectorId: "conn-1",
        kind: "oxidized",
        credentialId: "cred-1",
        baseUrl: "https://ox.test",
        segredo: { valor: "tok", authMethod: "api_token" },
        timeoutMs: 1000,
      },
    });
    const r = await lerOxidizedDoDispositivo(
      sqlMock(),
      escopo,
      ator,
      "c",
      deviceId,
      null,
      null,
      "abcdef12",
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockRejectedValue(new CanalDoWorkerError("canal_indisponivel")),
    );
    expect(r).toMatchObject({
      state: "indisponivel",
      sanitizedError: "conector_indisponivel",
    });
  });
});