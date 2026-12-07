import { describe, expect, it, vi, beforeEach } from "vitest";
import type postgres from "postgres";
import {
  alvoRequerSessaoEscritaF2,
  alvoRequerSessaoEscritaF2PorBindingOuSlug,
  assertSessaoEscritaF2ParaHw,
  carregarSessaoEscritaF2Ativa,
  criarSessaoEscritaF2CmlIosxe,
  F2_CML_IOSXE_WRITE_SESSION_MAX_MS,
  LAB_CLASS_CML_IOSXE_VLAN,
} from "../../lib/automacao/f2-cml-iosxe-write-session.js";
import { DomainError } from "../../lib/api/session.js";
import { recordAudit } from "../../lib/audit/writer.js";
import { alvoRequerSessaoEscritaSc134 } from "../../lib/automacao/sc134-write-session.js";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

describe("alvoRequerSessaoEscritaF2 (F2 ≠ SC-134)", () => {
  it("exige sessão só para lab_cml_iosxe_vlan", () => {
    expect(
      alvoRequerSessaoEscritaF2({
        lab_class: LAB_CLASS_CML_IOSXE_VLAN,
        inventory_name: "lab-cml-iosxe-hw",
      }),
    ).toBe(true);
    expect(
      alvoRequerSessaoEscritaF2({
        lab_class: "lab_routeros_vlan",
        inventory_name: "rb5009-lab",
      }),
    ).toBe(false);
    expect(
      alvoRequerSessaoEscritaF2({
        lab_class: "simulador_iosxe_vlan",
        inventory_name: "sim-iosxe",
      }),
    ).toBe(false);
  });

  it("NÃO amplia alvoRequerSessaoEscritaSc134 para CML", () => {
    expect(
      alvoRequerSessaoEscritaSc134({
        lab_class: LAB_CLASS_CML_IOSXE_VLAN,
        inventory_name: "lab-cml-iosxe-hw",
      }),
    ).toBe(false);
  });

  it("slug HW CML também exige sessão F2", () => {
    expect(
      alvoRequerSessaoEscritaF2PorBindingOuSlug(
        { lab_class: "lab_routeros_vlan", inventory_name: "x" },
        "lab-cml-iosxe-vlan",
      ),
    ).toBe(true);
    expect(
      alvoRequerSessaoEscritaF2PorBindingOuSlug(
        { lab_class: "simulador_iosxe_vlan" },
        "lab-iosxe-vlan",
      ),
    ).toBe(false);
  });
});

describe("assertSessaoEscritaF2ParaHw", () => {
  it("libera alvo não-CML sem consultar sessão", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2ParaHw(
        tx,
        { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        "lab-routeros-vlan",
        "d1",
      ),
    ).resolves.toBeNull();
  });

  it("409 f2_cml_iosxe_sessao_obrigatoria quando CML sem sessão", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2ParaHw(
        tx,
        { lab_class: LAB_CLASS_CML_IOSXE_VLAN, inventory_name: "lab-cml-iosxe-hw" },
        "lab-cml-iosxe-vlan",
        "d1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "f2_cml_iosxe_sessao_obrigatoria" });
  });

  it("retorna sessão quando ativa e device_id casa", async () => {
    const sessao = {
      id: "f2-s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "auth f2 cml",
      backup_ref: null,
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const tx = (() => Promise.resolve([sessao])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2ParaHw(
        tx,
        { lab_class: LAB_CLASS_CML_IOSXE_VLAN },
        null,
        "d1",
      ),
    ).resolves.toMatchObject({ id: "f2-s1" });
  });

  it("409 quando deviceId ausente no caminho HW (B-044-F2)", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2ParaHw(
        tx,
        { lab_class: LAB_CLASS_CML_IOSXE_VLAN, inventory_name: "lab-cml-iosxe-hw" },
        "lab-cml-iosxe-vlan",
        null,
      ),
    ).rejects.toMatchObject({ status: 409, code: "f2_cml_iosxe_sessao_obrigatoria" });
  });
});

describe("carregarSessaoEscritaF2Ativa", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("devolve null se vazio", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    expect(await carregarSessaoEscritaF2Ativa(tx, new Date(), "d1")).toBeNull();
  });

  it("B-044-F2: sem deviceId → null (não autoriza sessão global)", async () => {
    const tx = (() =>
      Promise.resolve([
        {
          id: "s-global",
          device_id: null,
          status: "ativa",
        },
      ])) as unknown as postgres.TransactionSql;
    expect(await carregarSessaoEscritaF2Ativa(tx)).toBeNull();
    expect(await carregarSessaoEscritaF2Ativa(tx, new Date(), null)).toBeNull();
  });

  it("B-044-F2: SQL exige device_id exato (não casa nulo)", async () => {
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      queries.push(strings.join("?"));
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await carregarSessaoEscritaF2Ativa(tx, new Date(), "d-hw");
    expect(queries[0]).toContain("device_id =");
    expect(queries[0]).not.toMatch(/device_id is null/i);
  });
});

describe("criarSessaoEscritaF2CmlIosxe", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };

  it("B-044-F2: 400 sem device_id", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2CmlIosxe(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("400 se janela > 2h", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    const starts = new Date("2099-01-01T00:00:00Z");
    const ends = new Date(starts.getTime() + F2_CML_IOSXE_WRITE_SESSION_MAX_MS + 1);
    await expect(
      criarSessaoEscritaF2CmlIosxe(
        tx,
        scope,
        "pm-1",
        {
          starts_at: starts,
          ends_at: ends,
          justification: "sessão f2",
          device_id: "d-cml",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("409 alvo_nao_laboratorio se device sem lab_cml_iosxe_vlan", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-hw",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "alvo_nao_laboratorio" });
  });

  it("409 binding_lab_ambiguo se duas classes ativas, sem insert", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_cml_iosxe_vlan", inventory_name: "lab-cml" },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-hw",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "binding_lab_ambiguo" });
  });

  it("persiste e audita quando lab_class CML", async () => {
    const sessao = {
      id: "f2-s1",
      starts_at: new Date("2099-01-01T00:00:00Z"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "ativa" as const,
      authorized_by: "pm-1",
      justification: "sessão f2",
      backup_ref: null,
      device_id: "d-cml",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: LAB_CLASS_CML_IOSXE_VLAN, inventory_name: "lab-cml-iosxe-hw" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-cml" }]);
      }
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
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

    const out = await criarSessaoEscritaF2CmlIosxe(
      fn,
      scope,
      "pm-1",
      {
        starts_at: sessao.starts_at,
        ends_at: sessao.ends_at,
        justification: "sessão f2",
        device_id: "d-cml",
      },
        "corr-1",
    );
    expect(out.id).toBe("f2-s1");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.f2_cml_iosxe_write_session.created",
      }),
    );
  });

  it("janela já vencida não insere", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2CmlIosxe(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2020-01-01T00:00:00Z"),
          ends_at: new Date("2020-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-cml",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("sessão vencida sai de ativa e a próxima insere", async () => {
    const sessao = {
      id: "f2-nova",
      starts_at: new Date("2099-01-01T00:00:00Z"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "ativa" as const,
      authorized_by: "pm-1",
      justification: "sessão f2",
      backup_ref: null,
      device_id: "d-cml",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: LAB_CLASS_CML_IOSXE_VLAN, inventory_name: "lab-cml-iosxe-hw" },
        ]);
      }
      if (q.includes("from device")) return Promise.resolve([{ id: "d-cml" }]);
      if (q.includes("set status = 'expirada'")) return Promise.resolve([{ id: "f2-velha" }]);
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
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
    const out = await criarSessaoEscritaF2CmlIosxe(
      fn,
      scope,
      "pm-1",
      {
        starts_at: sessao.starts_at,
        ends_at: sessao.ends_at,
        justification: "sessão f2",
        device_id: "d-cml",
      },
      "corr-expira",
    );
    expect(out.id).toBe("f2-nova");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.f2_cml_iosxe_write_session.expired",
        targetId: "f2-velha",
      }),
    );
  });

  it("23505 da corrida vira cml_sessao_ativa_existente", async () => {
    vi.mocked(recordAudit).mockClear();
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: LAB_CLASS_CML_IOSXE_VLAN, inventory_name: "lab-cml-iosxe-hw" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-cml" }]);
      }
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
        return Promise.reject(Object.assign(new Error("unique"), { code: "23505" }));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    let usouSavepoint = false;
    Object.assign(fn, {
      unsafe: (s: string) => s,
      json: (v: unknown) => v,
      savepoint: (a: unknown, b?: unknown) => {
        usouSavepoint = true;
        const cb = typeof a === "function" ? a : b;
        return (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
      },
    });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-cml",
        },
        "corr-corrida",
      ),
    ).rejects.toMatchObject({ status: 409, code: "cml_sessao_ativa_existente" });
    expect(usouSavepoint).toBe(true);
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });

  it("device de outro escopo ou inexistente não insere", async () => {
    vi.mocked(recordAudit).mockClear();
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("insert into automation_f2_cml_iosxe_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-alheio",
        },
        "corr-alheio",
      ),
    ).rejects.toMatchObject({ status: 404, code: "dispositivo_nao_encontrado" });
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });
});

describe("revogar / listar F2", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };

  it("revogar marca revogada", async () => {
    const { revogarSessaoEscritaF2CmlIosxe } = await import(
      "../../lib/automacao/f2-cml-iosxe-write-session.js"
    );
    const row = {
      id: "f2-s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "revogada" as const,
      authorized_by: "pm",
      justification: "ok",
      backup_ref: null,
      device_id: null,
      created_at: new Date(),
      revoked_at: new Date(),
      revoked_by: "pm",
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_f2_cml_iosxe_write_session")) {
        return Promise.resolve([row]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const out = await revogarSessaoEscritaF2CmlIosxe(tx, scope, "pm", "f2-s1", "corr");
    expect(out.status).toBe("revogada");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.f2_cml_iosxe_write_session.revoked",
      }),
    );
  });

  it("revogar 404 se inexistente", async () => {
    const { revogarSessaoEscritaF2CmlIosxe } = await import(
      "../../lib/automacao/f2-cml-iosxe-write-session.js"
    );
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      revogarSessaoEscritaF2CmlIosxe(tx, scope, "pm", "missing", "corr"),
    ).rejects.toMatchObject({ status: 404, code: "sessao_nao_encontrada" });
  });

  it("DomainError código estável", () => {
    const err = new DomainError(409, "f2_cml_iosxe_sessao_obrigatoria");
    expect(err.status).toBe(409);
    expect(err.code).toBe("f2_cml_iosxe_sessao_obrigatoria");
  });

  it("listarSessoesEscritaF2CmlIosxe devolve items", async () => {
    const { listarSessoesEscritaF2CmlIosxe } = await import(
      "../../lib/automacao/f2-cml-iosxe-write-session.js"
    );
    const row = {
      id: "f2-s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "ok",
      backup_ref: null,
      device_id: null,
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("from automation_f2_cml_iosxe_write_session")) {
        return Promise.resolve([row]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const out = await listarSessoesEscritaF2CmlIosxe(tx);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]?.id).toBe("f2-s1");
  });

  it("wrappers e validações de criação cobrem ramos restantes", async () => {
    const {
      F2_CML_IOSXE_SESSION_MAX_MINUTES,
      assertSessaoEscritaF2CmlIosxe,
      carregarSessaoEscritaF2CmlIosxeAtiva,
      criarSessaoEscritaF2CmlIosxe,
      playbookRequerSessaoEscritaF2CmlIosxe,
    } = await import("../../lib/automacao/f2-cml-iosxe-write-session.js");

    expect(F2_CML_IOSXE_SESSION_MAX_MINUTES).toBe(120);
    expect(playbookRequerSessaoEscritaF2CmlIosxe("lab-cml-iosxe-vlan")).toBe(true);
    expect(playbookRequerSessaoEscritaF2CmlIosxe("lab-iosxe-vlan")).toBe(false);

    const txEmpty = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      carregarSessaoEscritaF2CmlIosxeAtiva(txEmpty, new Date(), "d1"),
    ).resolves.toBeNull();
    await expect(
      assertSessaoEscritaF2CmlIosxe(txEmpty, {
        binding: { lab_class: LAB_CLASS_CML_IOSXE_VLAN },
        deviceId: "d1",
      }),
    ).rejects.toMatchObject({ code: "f2_cml_iosxe_sessao_obrigatoria" });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        txEmpty,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "ab",
          device_id: "d-cml",
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        txEmpty,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T02:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão válida",
          device_id: "d-cml",
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        txEmpty,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T03:00:00Z"),
          justification: "sessão longa demais",
          device_id: "d-cml",
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });

    await expect(
      criarSessaoEscritaF2CmlIosxe(
        txEmpty,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "",
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });

    const txBind = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan", inventory_name: "x" }]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-wrong" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2CmlIosxe(
        txBind,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          device_id: "d-wrong",
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "alvo_nao_laboratorio" });
  });
});
