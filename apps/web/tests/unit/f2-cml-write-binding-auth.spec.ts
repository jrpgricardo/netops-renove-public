import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

import { DomainError } from "../../lib/api/session.js";
import { recordAudit } from "../../lib/audit/writer.js";
import { bindWrite, restoreRo } from "../../lib/automacao/f2-cml-iosxe-write-binding.js";
import { withF2CmlIosxeWriteBindingAutorizado } from "../../lib/automacao/f2-cml-write-binding-auth.js";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/automacao/f2-cml-iosxe-write-binding.js", () => ({
  bindWrite: vi.fn(),
  restoreRo: vi.fn(),
  F2_CML_IOSXE_ALIAS_RO: "cml-iosxe-lab-ro",
  F2_CML_IOSXE_ALIAS_WRITE: "cml-iosxe-lab-write",
}));

const DEVICE = "11111111-1111-4111-8111-111111111111";
const ESCOPO = { orgId: "org-1", environmentId: "env-1" };
const CORR = "corr-offline-1";

type Sessao = {
  id: string;
  status: "ativa" | "revogada";
  starts_at: Date;
  ends_at: Date;
  device_id: string | null;
  binding_state: string | null;
  binding_correlation_id: string | null;
  execute_binding_consumed: boolean | null;
  rollback_binding_consumed: boolean | null;
};

function sessao(parcial: Partial<Sessao> = {}): Sessao {
  return {
    id: "sess-1",
    status: "ativa",
    starts_at: new Date(Date.now() - 60_000),
    ends_at: new Date(Date.now() + 3_600_000),
    device_id: DEVICE,
    binding_state: "nenhum",
    binding_correlation_id: null,
    execute_binding_consumed: false,
    rollback_binding_consumed: false,
    ...parcial,
  };
}

function criarTx(opts: { sessao?: Sessao | null; alias?: string | null; semDevice?: boolean }) {
  const queries: string[] = [];
  const tx = ((strings: TemplateStringsArray) => {
    const text = strings.join(" ");
    queries.push(text);
    if (text.includes("for update")) return Promise.resolve(opts.sessao ? [opts.sessao] : []);
    if (text.includes("k.alias")) {
      if (opts.semDevice) return Promise.resolve([]);
      return Promise.resolve([{ alias: opts.alias === undefined ? "cml-iosxe-lab-ro" : opts.alias }]);
    }
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  return { tx, queries };
}

const bound = {
  deviceId: DEVICE,
  previousCredentialId: "cred-ro",
  writeCredentialId: "cred-write",
  writeAlias: "cml-iosxe-lab-write" as const,
  roAlias: "cml-iosxe-lab-ro" as const,
  previousAlias: "cml-iosxe-lab-ro",
  host: "lab.example",
};

describe("withF2CmlIosxeWriteBindingAutorizado", () => {
  beforeEach(() => {
    vi.mocked(recordAudit).mockReset();
    vi.mocked(bindWrite).mockReset();
    vi.mocked(restoreRo).mockReset();
    vi.mocked(bindWrite).mockResolvedValue(bound);
    vi.mocked(restoreRo).mockResolvedValue({
      deviceId: DEVICE,
      restoredCredentialId: "cred-ro",
      restoredAlias: "cml-iosxe-lab-ro",
      host: "lab.example",
    });
  });

  it("sem sessão não chama bind nem auditoria", async () => {
    const { tx } = criarTx({ sessao: null });
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.resolve("nao"),
    ).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe("f2_cml_iosxe_sessao_obrigatoria");
    expect(bindWrite).not.toHaveBeenCalled();
    expect(restoreRo).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("WRITE em repouso audita negação e não troca credencial", async () => {
    const { tx } = criarTx({ sessao: sessao(), alias: "cml-iosxe-lab-write" });
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.resolve("nao"),
    ).then(() => null, (e: unknown) => e);
    expect((err as DomainError).code).toBe("cml_write_persistente_proibido");
    expect(bindWrite).not.toHaveBeenCalled();
    expect(vi.mocked(recordAudit).mock.calls[0]?.[2]).toMatchObject({
      action: "automation.f2_cml_write_binding.transition",
      outcome: "negado",
      params: { reason: "cml_write_persistente_proibido" },
    });
  });

  it("execute troca para WRITE, chama o trabalho e restaura RO", async () => {
    const { tx, queries } = criarTx({ sessao: sessao() });
    const visto: string[] = [];
    const result = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", (atual) => {
        visto.push(atual.writeAlias);
        return Promise.resolve("ok");
      },
    );
    expect(result).toBe("ok");
    expect(visto).toEqual(["cml-iosxe-lab-write"]);
    expect(bindWrite).toHaveBeenCalledOnce();
    expect(restoreRo).toHaveBeenCalledWith(
      tx, ESCOPO, "ator", CORR, DEVICE, "cred-ro",
    );
    expect(queries.some((q) => q.includes("write_temporario"))).toBe(true);
    expect(queries.some((q) => q.includes("ro_restaurada"))).toBe(true);
    expect(queries.some((q) => q.includes("inconsistente_bloqueado"))).toBe(false);
  });

  it("bind que acha WRITE persistente vira código estável e não restaura", async () => {
    const { tx } = criarTx({ sessao: sessao() });
    vi.mocked(bindWrite).mockRejectedValue(new DomainError(409, "device_ja_apontando_write"));
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.resolve("nao"),
    ).then(() => null, (e: unknown) => e);
    expect((err as DomainError).code).toBe("cml_write_persistente_proibido");
    expect(restoreRo).not.toHaveBeenCalled();
  });

  it("falha do restore marca inconsistente e não devolve sucesso", async () => {
    const { tx, queries } = criarTx({ sessao: sessao() });
    vi.mocked(restoreRo).mockRejectedValue(new Error("restore falhou"));
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.resolve("ok"),
    ).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe("cml_write_inconsistente_bloqueado");
    expect((err as DomainError).status).toBe(500);
    expect(queries.some((q) => q.includes("inconsistente_bloqueado"))).toBe(true);
  });

  it("erro do trabalho sobrevive ao restore bem-sucedido", async () => {
    const { tx } = criarTx({ sessao: sessao() });
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.reject(new Error("launch falhou")),
    ).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("launch falhou");
    expect(restoreRo).toHaveBeenCalledOnce();
  });

  it("falha do trabalho e do restore não vira sucesso", async () => {
    const { tx } = criarTx({ sessao: sessao() });
    vi.mocked(restoreRo).mockRejectedValue(new Error("restore falhou"));
    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "execute", () => Promise.reject(new Error("launch falhou")),
    ).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(AggregateError);
    expect((err as AggregateError).errors.map((e) => (e as Error).message)).toEqual([
      "launch falhou",
      "restore falhou",
      "cml_write_inconsistente_bloqueado",
    ]);
  });

  it("rollback que falha antes do launch não consome a transição", async () => {
    const consumos: unknown[][] = [];
    const base = sessao({
      binding_state: "ro_restaurada",
      execute_binding_consumed: true,
    });
    const tx = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("ro_restaurada")) consumos.push(vals);
      if (text.includes("for update")) return Promise.resolve([base]);
      if (text.includes("k.alias")) {
        return Promise.resolve([{ alias: "cml-iosxe-lab-ro" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    const err = await withF2CmlIosxeWriteBindingAutorizado(
      tx,
      ESCOPO,
      "ator",
      CORR,
      DEVICE,
      "rollback",
      () => Promise.reject(new DomainError(409, "motor_indisponivel")),
    ).then(() => null, (e: unknown) => e);

    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe("motor_indisponivel");
    expect(restoreRo).toHaveBeenCalledOnce();
    expect(consumos[0]?.[0]).toBe(false);
    expect(consumos[0]?.[1]).toBe(false);
  });

  it("rollback só depois da execução consumida e RO restaurada", async () => {
    const { tx } = criarTx({
      sessao: sessao({
        binding_state: "ro_restaurada",
        execute_binding_consumed: true,
      }),
    });
    const result = await withF2CmlIosxeWriteBindingAutorizado(
      tx, ESCOPO, "ator", CORR, DEVICE, "rollback", () => Promise.resolve("rb"),
    );
    expect(result).toBe("rb");
    expect(bindWrite).toHaveBeenCalledOnce();
    expect(restoreRo).toHaveBeenCalledOnce();
  });
});
