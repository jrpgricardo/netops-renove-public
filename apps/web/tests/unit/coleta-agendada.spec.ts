import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { executarColetaNapalm } from "@/lib/devices/coleta-agendada.js";

const estado = vi.hoisted(() => ({ ok: true, falha: false }));

vi.mock("@/lib/scope/context.js", () => ({
  withScope: async (_sql: unknown, _escopo: unknown, fn: (tx: unknown) => Promise<unknown>) => fn({}),
}));

vi.mock("@/lib/rbac/principal.js", () => ({
  resolvePrincipal: () =>
    Promise.resolve(
      estado.ok
        ? { ok: true, role: "admin_plataforma", unitRestriction: [], userId: "u", orgStatus: "ativa" }
        : { ok: false, reason: "sem_acesso_ao_par" },
    ),
}));

vi.mock("@/lib/identity/claim.js", () => ({ emitirClaim: () => Promise.resolve("claim") }));
vi.mock("@/lib/identity/transit.js", () => ({ transitFromEnv: () => ({}) }));
vi.mock("@/lib/audit/uuid7.js", () => ({ uuidV7: () => "cid" }));

function tx(linhas: unknown[]): postgres.TransactionSql {
  const chamada = () => linhas;
  return Object.assign(chamada, { json: (v: unknown) => v }) as unknown as postgres.TransactionSql;
}

const linha = {
  org_id: "org",
  environment_id: "env",
  device_id: "dev",
  actor_id: "ator",
};

describe("coleta NAPALM agendada", () => {
  beforeEach(() => {
    estado.ok = true;
    estado.falha = false;
    process.env.CLAIM_AUDIENCE = "teste";
  });

  it("não chama o equipamento quando não há alvo", async () => {
    const coletarFatos = vi.fn();
    await executarColetaNapalm(tx([]), { coletarFatos, sql: {} as postgres.Sql });
    expect(coletarFatos).not.toHaveBeenCalled();
  });

  it("coleta fatos, interfaces e vizinhos do alvo", async () => {
    const coletarFatos = vi.fn(() => Promise.resolve(undefined));
    const coletarInterfaces = vi.fn(() => Promise.resolve(undefined));
    const coletarVizinhos = vi.fn(() => Promise.resolve(undefined));
    await executarColetaNapalm(tx([linha]), {
      sql: {} as postgres.Sql,
      coletarFatos,
      coletarInterfaces,
      coletarVizinhos,
      timeoutMs: 1000,
    });
    expect(coletarFatos).toHaveBeenCalledOnce();
    expect(coletarInterfaces).toHaveBeenCalledOnce();
    expect(coletarVizinhos).toHaveBeenCalledOnce();
    const chamada = coletarFatos.mock.calls[0] as unknown[] | undefined;
    expect(chamada?.[6]).toBe(1000);
  });

  it("sem audiência da claim não abre sessão no equipamento", async () => {
    delete process.env.CLAIM_AUDIENCE;
    const coletarFatos = vi.fn();
    await executarColetaNapalm(tx([linha]), { coletarFatos, sql: {} as postgres.Sql });
    expect(coletarFatos).not.toHaveBeenCalled();
  });

  it("ator sem acesso não coleta e uma exceção não derruba o ciclo", async () => {
    estado.ok = false;
    const coletarFatos = vi.fn();
    await executarColetaNapalm(tx([linha]), { coletarFatos, sql: {} as postgres.Sql });
    expect(coletarFatos).not.toHaveBeenCalled();

    estado.ok = true;
    estado.falha = true;
    const quebra = vi.fn(() => Promise.reject(new Error("canal")));
    await expect(
      executarColetaNapalm(tx([linha, linha]), {
        sql: {} as postgres.Sql,
        coletarFatos: quebra,
        coletarInterfaces: vi.fn(),
        coletarVizinhos: vi.fn(),
      }),
    ).resolves.toBeUndefined();
    expect(quebra).toHaveBeenCalledTimes(2);
  });
});
