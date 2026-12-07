import { describe, expect, it, vi, beforeEach } from "vitest";
import type postgres from "postgres";
import {
  alvoRequerSessaoEscritaSc134,
  SIM_ROUTEROS_VLAN_INVENTORY,
  carregarSessaoEscritaAtiva,
  assertSessaoEscritaParaHw,
  classificarBindingsLab,
  criarSessaoEscritaSc134,
} from "../../lib/automacao/sc134-write-session.js";
import { DomainError } from "../../lib/api/session.js";
import { recordAudit } from "../../lib/audit/writer.js";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

describe("alvoRequerSessaoEscritaSc134 (T1265)", () => {
  it("exige sessão só para lab_routeros_vlan fora do simulador Compose", () => {
    expect(
      alvoRequerSessaoEscritaSc134({
        lab_class: "lab_routeros_vlan",
        inventory_name: "rb5009-lab",
      }),
    ).toBe(true);
    expect(
      alvoRequerSessaoEscritaSc134({
        lab_class: "lab_routeros_vlan",
        inventory_name: SIM_ROUTEROS_VLAN_INVENTORY,
      }),
    ).toBe(false);
    expect(
      alvoRequerSessaoEscritaSc134({
        lab_class: "simulador_iosxe_vlan",
        inventory_name: "sim-iosxe",
      }),
    ).toBe(false);
  });
});

describe("assertSessaoEscritaParaHw", () => {
  it("libera simulador sem consultar sessão", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaParaHw(
        tx,
        { lab_class: "lab_routeros_vlan", inventory_name: SIM_ROUTEROS_VLAN_INVENTORY },
        "d1",
      ),
    ).resolves.toBeNull();
  });

  it("409 quando HW sem sessão ativa", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaParaHw(
        tx,
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        "d1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "sessao_escrita_nao_autorizada" });
  });

  it("retorna sessão quando ativa e device_id casa", async () => {
    const sessao = {
      id: "s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "auth sc134",
      backup_ref: "offline-ref",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const tx = (() => Promise.resolve([sessao])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaParaHw(
        tx,
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        "d1",
      ),
    ).resolves.toMatchObject({ id: "s1" });
  });

  it("409 quando deviceId ausente no caminho HW (B-044)", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaParaHw(
        tx,
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        null,
      ),
    ).rejects.toMatchObject({ status: 409, code: "sessao_escrita_nao_autorizada" });
  });
});

describe("carregarSessaoEscritaAtiva", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("devolve null se vazio", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    expect(await carregarSessaoEscritaAtiva(tx, new Date(), "d1")).toBeNull();
  });

  it("B-044: sem deviceId → null (não autoriza sessão global)", async () => {
    const tx = (() =>
      Promise.resolve([
        {
          id: "s-global",
          device_id: null,
          status: "ativa",
        },
      ])) as unknown as postgres.TransactionSql;
    expect(await carregarSessaoEscritaAtiva(tx)).toBeNull();
    expect(await carregarSessaoEscritaAtiva(tx, new Date(), null)).toBeNull();
  });

  it("B-044: SQL exige device_id exato (não casa nulo)", async () => {
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      queries.push(strings.join("?"));
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await carregarSessaoEscritaAtiva(tx, new Date(), "d-hw");
    expect(queries[0]).toContain("device_id =");
    expect(queries[0]).not.toMatch(/device_id is null/i);
  });
});

describe("DomainError T1265", () => {
  it("código estável", () => {
    const err = new DomainError(409, "sessao_escrita_nao_autorizada");
    expect(err.status).toBe(409);
    expect(err.code).toBe("sessao_escrita_nao_autorizada");
  });
});

describe("criarSessaoEscritaSc134 baseline (T1285)", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };

  function txHw(binding: { lab_class: string; inventory_name: string }): postgres.TransactionSql {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([binding]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });
    return fn;
  }

  it("B-044: 400 sem device_id", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaSc134(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("409 lab_baseline_ausente sem probe em HW", async () => {
    await expect(
      criarSessaoEscritaSc134(
        txHw({ lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" }),
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-hw",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "lab_baseline_ausente" });
  });

  it("duas classes ativas recusam a sessão antes do baseline", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_cml_iosxe_vlan", inventory_name: "cml-lab" },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaSc134(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-hw",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "binding_lab_ambiguo" });
  });

  it("409 quando probe falha — sem insert", async () => {
    const tx = txHw({ lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" });
    await expect(
      criarSessaoEscritaSc134(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-hw",
        },
        "corr-1",
        {
          baselineProbe: () =>
            Promise.resolve({ ok: false as const, codigo: "routeros_bridge_ausente" }),
        },
      ),
    ).rejects.toMatchObject({ status: 409, code: "routeros_bridge_ausente" });
  });

  it("persiste quando probe ok", async () => {
    const sessao = {
      id: "s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm-1",
      justification: "sessão lab",
      backup_ref: null,
      device_id: "d-hw",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" }]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.resolve([sessao]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, {
      unsafe: (s: string) => s,
      json: (v: unknown) => v,
      savepoint: (a: unknown, b?: unknown) => {
        const cb = typeof a === "function" ? a : b;
        return (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
      },
    });

    const out = await criarSessaoEscritaSc134(
      fn,
      scope,
      "pm-1",
      {
        starts_at: sessao.starts_at,
        ends_at: sessao.ends_at,
        justification: "sessão lab",
        device_id: "d-hw",
      },
      "corr-1",
      { baselineProbe: () => Promise.resolve({ ok: true as const }) },
    );
    expect(out.id).toBe("s1");
    expect(vi.mocked(recordAudit)).toHaveBeenCalled();
  });

  it("recusa segunda sessão ativa no mesmo device, sem insert", async () => {
    vi.mocked(recordAudit).mockClear();
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "outro", inventory_name: "sim" }]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("from automation_sc134_write_session")) {
        return Promise.resolve([{ id: "ja-ativa" }]);
      }
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    await expect(
      criarSessaoEscritaSc134(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-hw",
        },
        "corr-dup",
      ),
    ).rejects.toMatchObject({ status: 409, code: "sc134_sessao_ativa_existente" });
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });

  it("device de outro escopo ou inexistente não insere", async () => {
    vi.mocked(recordAudit).mockClear();
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    await expect(
      criarSessaoEscritaSc134(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-alheio",
        },
        "corr-alheio",
      ),
    ).rejects.toMatchObject({ status: 404, code: "dispositivo_nao_encontrado" });
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });

  it("23505 da corrida vira sc134_sessao_ativa_existente, sem auditoria", async () => {
    vi.mocked(recordAudit).mockClear();
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_sc134_write_session")) {
        return Promise.reject(Object.assign(new Error("unique"), { code: "23505" }));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    let usouSavepoint = false;
    Object.assign(fn, {
      savepoint: (a: unknown, b?: unknown) => {
        usouSavepoint = true;
        const cb = typeof a === "function" ? a : b;
        return (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
      },
    });

    await expect(
      criarSessaoEscritaSc134(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01"),
          ends_at: new Date("2099-01-01"),
          justification: "sessão lab",
          device_id: "d-hw",
        },
        "corr-corrida",
      ),
    ).rejects.toMatchObject({ status: 409, code: "sc134_sessao_ativa_existente" });
    expect(usouSavepoint).toBe(true);
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });
});

describe("revogar / listar / binding (T1265)", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };

  it("revogarSessaoEscritaSc134 marca revogada", async () => {
    const { revogarSessaoEscritaSc134 } = await import(
      "../../lib/automacao/sc134-write-session.js"
    );
    const row = {
      id: "s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "revogada" as const,
      authorized_by: "pm",
      justification: "ok",
      backup_ref: null,
      device_id: "d-hw",
      created_at: new Date(),
      revoked_at: new Date(),
      revoked_by: "pm",
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_sc134_write_session")) {
        return Promise.resolve([row]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const out = await revogarSessaoEscritaSc134(tx, scope, "pm", "s1", "corr");
    expect(out.status).toBe("revogada");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.sc134_write_session.revoked" }),
    );
  });

  it("revogarSessaoEscritaSc134 404 se inexistente", async () => {
    const { revogarSessaoEscritaSc134 } = await import(
      "../../lib/automacao/sc134-write-session.js"
    );
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(revogarSessaoEscritaSc134(tx, scope, "pm", "missing", "corr")).rejects.toMatchObject(
      { status: 404, code: "sessao_nao_encontrada" },
    );
  });

  it("listarSessoesEscritaSc134 devolve items", async () => {
    const { listarSessoesEscritaSc134 } = await import(
      "../../lib/automacao/sc134-write-session.js"
    );
    const tx = (() =>
      Promise.resolve([
        {
          id: "s1",
          starts_at: new Date(),
          ends_at: new Date(),
          status: "ativa",
          authorized_by: "pm",
          justification: "j",
          backup_ref: null,
          device_id: "d-hw",
          created_at: new Date(),
          revoked_at: null,
          revoked_by: null,
        },
      ])) as unknown as postgres.TransactionSql;
    await expect(listarSessoesEscritaSc134(tx)).resolves.toMatchObject({
      items: [{ id: "s1" }],
    });
  });

  it("carregarBindingLabAtivo null ou row", async () => {
    const { carregarBindingLabAtivo } = await import(
      "../../lib/automacao/sc134-write-session.js"
    );
    const empty = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(carregarBindingLabAtivo(empty, "d1")).resolves.toBeNull();
    const tx = (() =>
      Promise.resolve([
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
      ])) as unknown as postgres.TransactionSql;
    await expect(carregarBindingLabAtivo(tx, "d1")).resolves.toEqual({
      lab_class: "lab_routeros_vlan",
      inventory_name: "rb5009-lab",
    });
  });

  it("classificarBindingsLab recusa duas classes ativas", () => {
    expect(classificarBindingsLab([])).toEqual({ status: "ausente" });
    expect(
      classificarBindingsLab([
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
      ]),
    ).toEqual({
      status: "unico",
      binding: { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
    });
    expect(
      classificarBindingsLab([
        { lab_class: "lab_cml_iosxe_vlan", inventory_name: "cml-lab" },
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
      ]),
    ).toEqual({ status: "ambiguo" });
  });
});
