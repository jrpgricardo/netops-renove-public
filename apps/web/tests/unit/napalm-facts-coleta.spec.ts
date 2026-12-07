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

import { recordAudit } from "@/lib/audit/writer.js";
import { resolverSegredoParaValidacao } from "@/lib/devices/secret-bridge.js";
import {
  coletarFatosNapalm,
  coletarInterfacesNapalm,
  lerUltimasInterfaces,
  lerUltimosFatos,
  prepararColeta,
} from "@/lib/devices/napalm-facts.js";

const resolver = vi.mocked(resolverSegredoParaValidacao);
const audit = vi.mocked(recordAudit);

const escopo = { orgId: "org-1", environmentId: "env-1" };
const ator = { userId: "u-1", principal: { role: "gestor" as const, unitRestriction: [] as const } };
const deviceId = "00000000-0000-0000-0000-000000000001";
const alvo = {
  deviceId,
  platformId: "ios-xe",
  vendorId: "cisco",
  managementAddress: "10.0.0.1",
  managementPort: 22,
  credentialId: "cred-1",
  credentialVersion: 1,
  authMethod: "ssh_password" as const,
  segredo: { fields: { password: "x" }, authMethod: "ssh_password" as const },
  fixedAddresses: ["10.0.0.1"],
  knownHostFingerprint: null,
  timeoutMs: 5000,
};

let txMockGlobal: postgres.TransactionSql;

function sqlBegin(): postgres.Sql {
  return {
    begin: async (inner: (tx: postgres.TransactionSql) => Promise<unknown>) => inner(txMockGlobal),
  } as postgres.Sql;
}

function txInserir(
  tabela: "device_napalm_facts" | "device_napalm_interfaces",
  linha: Record<string, unknown>,
): postgres.TransactionSql {
  const fn = ((strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes(`insert into ${tabela}`)) {
      return Promise.resolve([linha]);
    }
    if (q.includes(`from ${tabela}`) && q.includes("order by collected_at desc")) {
      return Promise.resolve([linha]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  (fn as unknown as { json: (v: unknown) => unknown }).json = (v: unknown) => v;
  return fn;
}

describe("napalm-facts · prepararColeta e coleta", () => {
  beforeEach(() => {
    audit.mockClear();
    resolver.mockReset();
    txMockGlobal = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
  });

  it("prepararColeta recusa sem permissão / plataforma / método", async () => {
    resolver.mockResolvedValueOnce({ ok: false, motivo: "sem_permissao" });
    expect(
      await prepararColeta(sqlBegin(), escopo, ator, "c", deviceId),
    ).toEqual({ recusado: true, motivo: "sem_permissao" });

    resolver.mockResolvedValueOnce({
      ok: true,
      alvo: { ...alvo, platformId: "desconhecida", authMethod: "ssh_password" },
    });
    expect(
      await prepararColeta(sqlBegin(), escopo, ator, "c", deviceId),
    ).toEqual({ recusado: true, motivo: "plataforma_nao_suportada" });

    resolver.mockResolvedValueOnce({
      ok: true,
      alvo: { ...alvo, authMethod: "winbox" as "ssh_password" },
    });
    expect(
      await prepararColeta(sqlBegin(), escopo, ator, "c", deviceId),
    ).toEqual({ recusado: true, motivo: "metodo_incompativel" });
  });

  it("coletarFatosNapalm persiste sucesso do cliente injetado", async () => {
    resolver.mockResolvedValue({ ok: true, alvo });
    const collected = new Date("2026-03-01T00:00:00Z");
    txMockGlobal = txInserir("device_napalm_facts", {
      outcome: "sucesso",
      driver: "ios",
      hostname: "sw1",
      fqdn: "sw1.lab",
      vendor: "cisco",
      model: "C9300",
      serial_number: "SN1",
      os_version: "17.9",
      uptime_seconds: "100",
      interface_names: ["Gi0/0"],
      sanitized_error: null,
      collected_at: collected,
    });

    const cliente = vi.fn().mockResolvedValue({
      outcome: "sucesso",
      durationMs: 10,
      sanitizedError: null,
      driver: "ios",
      hostname: "sw1",
      fqdn: "sw1.lab",
      vendor: "cisco",
      model: "C9300",
      serialNumber: "SN1",
      osVersion: "17.9",
      uptimeSeconds: 100,
      interfaceNames: ["Gi0/0"],
    });

    const r = await coletarFatosNapalm(
      sqlBegin(),
      escopo,
      ator,
      "corr-1",
      deviceId,
      vi.fn().mockResolvedValue("claim-1"),
      cliente,
    );
    expect("recusado" in r).toBe(false);
    if (!("recusado" in r)) {
      expect(r.hostname).toBe("sw1");
      expect(r.uptimeSeconds).toBe(100);
    }
    expect(cliente).toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      escopo,
      expect.objectContaining({ action: "device.napalm_facts" }),
    );
  });

  it("coletarFatosNapalm trata CanalDoWorkerError como coleta_indisponivel", async () => {
    resolver.mockResolvedValue({ ok: true, alvo });
    const collected = new Date();
    txMockGlobal = txInserir("device_napalm_facts", {
      outcome: "falha",
      driver: null,
      hostname: null,
      fqdn: null,
      vendor: null,
      model: null,
      serial_number: null,
      os_version: null,
      uptime_seconds: null,
      interface_names: [],
      sanitized_error: "coleta_indisponivel",
      collected_at: collected,
    });
    const cliente = vi.fn().mockRejectedValue(new CanalDoWorkerError("canal_indisponivel"));
    const r = await coletarFatosNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      deviceId,
      vi.fn().mockResolvedValue("claim"),
      cliente,
    );
    expect(r).toMatchObject({ outcome: "falha", sanitizedError: "coleta_indisponivel" });
  });

  it("coletarInterfacesNapalm persiste e mapeia interfaces", async () => {
    resolver.mockResolvedValue({ ok: true, alvo });
    const collected = new Date("2026-04-01T00:00:00Z");
    txMockGlobal = txInserir("device_napalm_interfaces", {
      outcome: "sucesso",
      driver: "ios",
      source: "get_interfaces",
      interfaces: [{ name: "Gi0/1", is_up: true, is_enabled: true }],
      sanitized_error: null,
      collected_at: collected,
    });

    const r = await coletarInterfacesNapalm(
      sqlBegin(),
      escopo,
      ator,
      "c",
      deviceId,
      vi.fn().mockResolvedValue("claim"),
      vi.fn().mockResolvedValue({
        outcome: "sucesso",
        durationMs: 1,
        sanitizedError: null,
        driver: "ios",
        source: "get_interfaces",
        interfaces: [{
          name: "Gi0/1",
          isUp: true,
          isEnabled: true,
          description: null,
          lastFlapped: null,
          speed: null,
          mtu: null,
          macAddress: null,
        }],
      }),
    );
    expect(r).toMatchObject({
      outcome: "sucesso",
      interfaces: [{ name: "Gi0/1", isUp: true }],
    });
  });

  it("lerUltimosFatos e lerUltimasInterfaces via tx", async () => {
    const quando = new Date("2026-05-01T00:00:00Z");
    const fatosTx = txInserir("device_napalm_facts", {
      outcome: "sucesso",
      driver: "ios",
      hostname: "r1",
      fqdn: null,
      vendor: "cisco",
      model: null,
      serial_number: null,
      os_version: null,
      uptime_seconds: "42",
      interface_names: [],
      sanitized_error: null,
      collected_at: quando,
    });
    const f = await lerUltimosFatos(fatosTx, deviceId);
    expect(f?.hostname).toBe("r1");
    expect(f?.uptimeSeconds).toBe(42);

    const ifaceTx = txInserir("device_napalm_interfaces", {
      outcome: "sucesso",
      driver: "ios",
      source: "get_interfaces",
      interfaces: [{ name: "Lo0", is_up: true }],
      sanitized_error: null,
      collected_at: quando,
    });
    const i = await lerUltimasInterfaces(ifaceTx, deviceId);
    expect(i?.interfaces[0]?.name).toBe("Lo0");
  });
});