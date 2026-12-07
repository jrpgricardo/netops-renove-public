import { describe, expect, it, vi, beforeEach } from "vitest";
import type postgres from "postgres";
import {
  alvoRequerSessaoEscritaF2Fortios,
  alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug,
  assertSessaoEscritaF2Fortios,
  carregarSessaoEscritaF2FortiosAtiva,
  criarSessaoEscritaF2Fortios,
  F2_FORTIOS_WRITE_SESSION_MAX_MS,
  LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
  playbookRequerSessaoEscritaF2Fortios,
} from "../../lib/automacao/f2-fortios-write-session.js";
import { DomainError } from "../../lib/api/session.js";
import { recordAudit } from "../../lib/audit/writer.js";
import { alvoRequerSessaoEscritaSc134 } from "../../lib/automacao/sc134-write-session.js";
import { alvoRequerSessaoEscritaF2 } from "../../lib/automacao/f2-cml-iosxe-write-session.js";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));

describe("alvoRequerSessaoEscritaF2Fortios (F2 ≠ SC-134 ≠ CML)", () => {
  it("exige sessão só para lab_fortios_address_object", () => {
    expect(
      alvoRequerSessaoEscritaF2Fortios({
        lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
        inventory_name: "lab-fortios-hw",
      }),
    ).toBe(true);
    expect(
      alvoRequerSessaoEscritaF2Fortios({
        lab_class: "lab_routeros_vlan",
        inventory_name: "rb5009-lab",
      }),
    ).toBe(false);
    expect(
      alvoRequerSessaoEscritaF2Fortios({
        lab_class: "lab_cml_iosxe_vlan",
        inventory_name: "lab-cml-iosxe-hw",
      }),
    ).toBe(false);
  });

  it("NÃO amplia SC-134 nem F2 CML para Forti address", () => {
    expect(
      alvoRequerSessaoEscritaSc134({
        lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
        inventory_name: "lab-fortios-hw",
      }),
    ).toBe(false);
    expect(
      alvoRequerSessaoEscritaF2({
        lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
        inventory_name: "lab-fortios-hw",
      }),
    ).toBe(false);
  });

  it("slug HW Forti também exige sessão F2", () => {
    expect(
      alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug(
        { lab_class: "lab_routeros_vlan", inventory_name: "x" },
        "lab-fortios-address-object-hw",
      ),
    ).toBe(true);
    expect(playbookRequerSessaoEscritaF2Fortios("lab-fortios-address-object")).toBe(
      false,
    );
    expect(playbookRequerSessaoEscritaF2Fortios("lab-fortios-fw-policy")).toBe(
      false,
    );
  });
});

describe("assertSessaoEscritaF2Fortios", () => {
  it("libera alvo não-Forti sem consultar sessão", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2Fortios(tx, {
        binding: { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        playbookSlug: "lab-routeros-vlan",
        deviceId: "d1",
      }),
    ).resolves.toBeNull();
  });

  it("409 f2_fortios_sessao_obrigatoria quando Forti sem sessão", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2Fortios(tx, {
        binding: {
          lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
          inventory_name: "lab-fortios-hw",
        },
        playbookSlug: "lab-fortios-address-object-hw",
        deviceId: "d1",
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "f2_fortios_sessao_obrigatoria",
    });
  });

  it("retorna sessão quando ativa e device_id casa", async () => {
    const sessao = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "auth f2 forti",
      backup_ref: "backup-lab-ref-1",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const tx = (() => Promise.resolve([sessao])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2Fortios(tx, {
        binding: { lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT },
        playbookSlug: null,
        deviceId: "d1",
      }),
    ).resolves.toMatchObject({ id: "f2-ftg-1" });
  });

  it("409 quando deviceId ausente no caminho HW (B-044-F2)", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      assertSessaoEscritaF2Fortios(tx, {
        binding: {
          lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
          inventory_name: "lab-fortios-hw",
        },
        playbookSlug: "lab-fortios-address-object-hw",
        deviceId: null,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "f2_fortios_sessao_obrigatoria",
    });
  });
});

describe("carregarSessaoEscritaF2FortiosAtiva", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("devolve null se vazio", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    expect(await carregarSessaoEscritaF2FortiosAtiva(tx, new Date(), "d1")).toBeNull();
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
    expect(await carregarSessaoEscritaF2FortiosAtiva(tx)).toBeNull();
    expect(await carregarSessaoEscritaF2FortiosAtiva(tx, new Date(), null)).toBeNull();
  });

  it("B-044-F2: SQL exige device_id exato (não casa nulo)", async () => {
    const queries: string[] = [];
    const tx = ((strings: TemplateStringsArray) => {
      queries.push(strings.join("?"));
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await carregarSessaoEscritaF2FortiosAtiva(tx, new Date(), "d-hw");
    expect(queries[0]).toContain("device_id =");
    expect(queries[0]).not.toMatch(/device_id is null/i);
  });
});

describe("criarSessaoEscritaF2Fortios", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };
  /** B-044-F2 / H-F2-M2: create exige UUID. */
  const DEVICE_UUID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const HW_HASH_IDA =
    "759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0";
  const HW_HASH_RB =
    "82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036";
  const LEGACY_HW_IDA =
    "80c43bfa3b19b8b317bbd1ced83e8c2b55f224e6ac58d23d0fd5faac2489eee5";

  function mockTxCreate(opts: {
    binding?: { lab_class: string; inventory_name: string } | null;
    write?: { id: string; status: string } | null;
    ro?: { id: string; status: string } | null;
    playbooks?: Array<{
      slug: string;
      content_hash: string;
      homologation_status: string;
      active: boolean;
      lab_only: boolean;
    }> | null;
    sessao?: Record<string, unknown>;
    ativa?: { id: string } | null;
    deviceVisivel?: boolean;
  }) {
    let credCalls = 0;
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        if (opts.binding === null) return Promise.resolve([]);
        return Promise.resolve([
          opts.binding ?? {
            lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
            inventory_name: "lab-fortios-hw",
          },
        ]);
      }
      if (q.includes("from credential") && q.includes("alias")) {
        credCalls += 1;
        if (credCalls === 1) {
          return Promise.resolve(
            opts.write === null
              ? []
              : [opts.write ?? { id: "cred-write", status: "ativa" }],
          );
        }
        return Promise.resolve(
          opts.ro === null
            ? []
            : [opts.ro ?? { id: "cred-ro", status: "ativa" }],
        );
      }
      if (q.includes("from automation_playbook")) {
        if (opts.playbooks === null) return Promise.resolve([]);
        return Promise.resolve(
          opts.playbooks ?? [
            {
              slug: "lab-fortios-address-object-hw",
              content_hash: HW_HASH_IDA,
              homologation_status: "homologado",
              active: true,
              lab_only: true,
            },
            {
              slug: "lab-fortios-address-object-hw-rollback",
              content_hash: HW_HASH_RB,
              homologation_status: "homologado",
              active: true,
              lab_only: true,
            },
          ],
        );
      }
      if (q.includes("from automation_f2_fortios_write_session") && q.includes("ativa")) {
        return Promise.resolve(opts.ativa ? [opts.ativa] : []);
      }
      if (q.includes("from device")) {
        if (opts.deviceVisivel === false) return Promise.resolve([]);
        return Promise.resolve([{ id: DEVICE_UUID }]);
      }
      if (q.includes("insert into automation_f2_fortios_write_session")) {
        if (!opts.sessao) {
          return Promise.reject(new Error("insert não deve ocorrer"));
        }
        return Promise.resolve([opts.sessao]);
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
    return fn;
  }

  it("B-044-F2: 400 sem device_id", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: "",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("H-F2-M2: 400 se device_id não é UUID", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: "d-ftg-not-uuid",
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("400 se backup_ref ausente/vazio", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "   ",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: "f2_fortios_backup_ref_obrigatorio",
    });
  });

  it("400 se janela > 2h", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    const starts = new Date("2099-01-01T00:00:00Z");
    const ends = new Date(starts.getTime() + F2_FORTIOS_WRITE_SESSION_MAX_MS + 1);
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm-1",
        {
          starts_at: starts,
          ends_at: ends,
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 400, code: "requisicao_malformada" });
  });

  it("409 alvo_nao_laboratorio se device sem lab_fortios_address_object", async () => {
    const fn = mockTxCreate({
      binding: {
        lab_class: "lab_routeros_vlan",
        inventory_name: "rb5009-lab",
      },
    });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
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
          {
            lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
            inventory_name: "lab-fortios-hw",
          },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: DEVICE_UUID }]);
      }
      if (q.includes("insert into automation_f2_fortios_write_session")) {
        return Promise.reject(new Error("insert não deve ocorrer"));
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "binding_lab_ambiguo" });
  });

  it("409 f2_fortios_write_ausente se alias WRITE não catalogado", async () => {
    const fn = mockTxCreate({ write: null });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_write_ausente" });
  });

  it("409 f2_fortios_write_ausente se WRITE === RO (metadata)", async () => {
    const fn = mockTxCreate({
      write: { id: "cred-same", status: "ativa" },
      ro: { id: "cred-same", status: "ativa" },
    });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_write_ausente" });
  });

  it("H-F2-M2: 409 PRECHECK_PLAYBOOK_HASH_DIVERGE se PG ≠ tip pin", async () => {
    const fn = mockTxCreate({
      playbooks: [
        {
          slug: "lab-fortios-address-object-hw",
          content_hash: LEGACY_HW_IDA,
          homologation_status: "homologado",
          active: true,
          lab_only: true,
        },
        {
          slug: "lab-fortios-address-object-hw-rollback",
          content_hash: HW_HASH_RB,
          homologation_status: "homologado",
          active: true,
          lab_only: true,
        },
      ],
    });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "PRECHECK_PLAYBOOK_HASH_DIVERGE",
    });
  });

  it("H-F2-M2: 409 PENDING_HW_HOMOLOGATION se playbook HW ausente no PG", async () => {
    const fn = mockTxCreate({ playbooks: null });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "PENDING_HW_HOMOLOGATION",
    });
  });

  it("H-F2-M2: 409 f2_fortios_go_implicito_proibido se claim_go_real_session", async () => {
    const fn = mockTxCreate({});

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
          claim_go_real_session: true,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "f2_fortios_go_implicito_proibido",
    });
  });

  it("H-F2-M2: rejeita flags otimistas inconsistentes (hw true + PG vazio)", async () => {
    const fn = mockTxCreate({ playbooks: null });

    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-1",
          device_id: DEVICE_UUID,
          optimistic_live: {
            roCredentialOperational: false,
            writeCredentialPresent: true,
            sodExecutorDistinct: false,
            windowValid: false,
            hostIdentityOk: true,
            objectPrecheckOk: false,
            connectivityOk: false,
            hwHomologated: true,
            vaultAvailable: false,
            sessionNotExpired: true,
            playbookHashAligned: false,
          },
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "PENDING_HW_HOMOLOGATION",
    });
  });

  it("persiste e audita quando lab_class Forti address (sem GO)", async () => {
    const sessao = {
      id: "f2-ftg-1",
      starts_at: new Date("2099-01-01T00:00:00Z"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "ativa" as const,
      authorized_by: "pm-1",
      justification: "sessão f2",
      backup_ref: "bk-lab-1",
      device_id: DEVICE_UUID,
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = mockTxCreate({ sessao });

    const out = await criarSessaoEscritaF2Fortios(
      fn,
      scope,
      "pm-1",
      {
        starts_at: sessao.starts_at,
        ends_at: sessao.ends_at,
        justification: "sessão f2",
        backup_ref: "bk-lab-1",
        device_id: DEVICE_UUID,
      },
      "corr-1",
    );
    expect(out.id).toBe("f2-ftg-1");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.f2_fortios_write_session.created",
        params: expect.objectContaining({
          preflight_verdict: "PRECHECK_PASS_FACTUAL",
          preflight_go_real_session: false,
        }) as Record<string, unknown>,
      }),
    );
  });

  it("recusa segunda sessão ativa no mesmo device", async () => {
    const fn = mockTxCreate({ ativa: { id: "f2-ja-ativa" } });
    await expect(
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-lab-1",
          device_id: DEVICE_UUID,
        },
        "corr-1",
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "f2_fortios_sessao_ativa_existente",
    });
  });

  it("23505 da corrida vira f2_fortios_sessao_ativa_existente, sem auditoria", async () => {
    vi.mocked(recordAudit).mockClear();
    let credCalls = 0;
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          {
            lab_class: LAB_CLASS_FORTIOS_ADDRESS_OBJECT,
            inventory_name: "lab-fortios-hw",
          },
        ]);
      }
      if (q.includes("from credential") && q.includes("alias")) {
        credCalls += 1;
        return Promise.resolve([
          credCalls === 1
            ? { id: "cred-write", status: "ativa" }
            : { id: "cred-ro", status: "ativa" },
        ]);
      }
      if (q.includes("from automation_playbook")) {
        return Promise.resolve([
          {
            slug: "lab-fortios-address-object-hw",
            content_hash: HW_HASH_IDA,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
          {
            slug: "lab-fortios-address-object-hw-rollback",
            content_hash: HW_HASH_RB,
            homologation_status: "homologado",
            active: true,
            lab_only: true,
          },
        ]);
      }
      if (q.includes("from device")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("insert into automation_f2_fortios_write_session")) {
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
      criarSessaoEscritaF2Fortios(
        fn,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-lab-1",
          device_id: DEVICE_UUID,
        },
        "corr-corrida",
      ),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_ativa_existente" });
    expect(usouSavepoint).toBe(true);
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });

  it("device de outro escopo ou inexistente não insere", async () => {
    vi.mocked(recordAudit).mockClear();
    const tx = mockTxCreate({ deviceVisivel: false, binding: null });
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm-1",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "sessão f2",
          backup_ref: "bk-lab-1",
          device_id: DEVICE_UUID,
        },
        "corr-alheio",
      ),
    ).rejects.toMatchObject({ status: 404, code: "dispositivo_nao_encontrado" });
    expect(vi.mocked(recordAudit)).not.toHaveBeenCalled();
  });

  it("400 se justification < 5", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      criarSessaoEscritaF2Fortios(
        tx,
        scope,
        "pm",
        {
          starts_at: new Date("2099-01-01T00:00:00Z"),
          ends_at: new Date("2099-01-01T01:00:00Z"),
          justification: "ab",
          backup_ref: "bk",
          device_id: DEVICE_UUID,
        },
        "corr",
      ),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });
  });
});

describe("revogar / listar F2 Forti", () => {
  const scope = { orgId: "org-1", environmentId: "env-1" };

  it("revogar marca revogada", async () => {
    const { revogarSessaoEscritaF2Fortios } = await import(
      "../../lib/automacao/f2-fortios-write-session.js"
    );
    const row = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "revogada" as const,
      authorized_by: "pm",
      justification: "ok ok",
      backup_ref: "bk",
      device_id: null,
      created_at: new Date(),
      revoked_at: new Date(),
      revoked_by: "pm",
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_f2_fortios_write_session")) {
        return Promise.resolve([row]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const out = await revogarSessaoEscritaF2Fortios(
      tx,
      scope,
      "pm",
      "f2-ftg-1",
      "corr",
    );
    expect(out.status).toBe("revogada");
    expect(vi.mocked(recordAudit)).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.f2_fortios_write_session.revoked",
      }),
    );
  });

  it("revogar 404 se inexistente", async () => {
    const { revogarSessaoEscritaF2Fortios } = await import(
      "../../lib/automacao/f2-fortios-write-session.js"
    );
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      revogarSessaoEscritaF2Fortios(tx, scope, "pm", "missing", "corr"),
    ).rejects.toMatchObject({ status: 404, code: "sessao_nao_encontrada" });
  });

  it("DomainError códigos fail-closed estáveis", () => {
    expect(new DomainError(409, "f2_fortios_sessao_obrigatoria").code).toBe(
      "f2_fortios_sessao_obrigatoria",
    );
    expect(new DomainError(409, "f2_fortios_sessao_expirada").code).toBe(
      "f2_fortios_sessao_expirada",
    );
    expect(new DomainError(409, "f2_fortios_write_ausente").code).toBe(
      "f2_fortios_write_ausente",
    );
    expect(new DomainError(400, "f2_fortios_operacao_nao_permitida").code).toBe(
      "f2_fortios_operacao_nao_permitida",
    );
    expect(new DomainError(400, "f2_fortios_backup_ref_obrigatorio").code).toBe(
      "f2_fortios_backup_ref_obrigatorio",
    );
  });

  it("listarSessoesEscritaF2Fortios devolve items", async () => {
    const { listarSessoesEscritaF2Fortios } = await import(
      "../../lib/automacao/f2-fortios-write-session.js"
    );
    const row = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01T01:00:00Z"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "ok ok",
      backup_ref: "bk",
      device_id: null,
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const tx = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("from automation_f2_fortios_write_session")) {
        return Promise.resolve([row]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    const out = await listarSessoesEscritaF2Fortios(tx);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]?.id).toBe("f2-ftg-1");
  });
});
