import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/automacao/awx-launch.js", () => ({
  lancarRollbackForaDaTransacao: vi.fn(),
}));
vi.mock("../../lib/automacao/f2-fortios-write-binding.js", () => ({
  withF2FortiosWriteBinding: vi.fn(),
  restoreFortiNaoPodeConfirmar: () => false,
}));
vi.mock("../../lib/automacao/f2-cml-write-binding-auth.js", () => ({
  withF2CmlIosxeWriteBindingAutorizado: vi.fn(
    async (
      _tx: unknown,
      _escopo: unknown,
      _ator: unknown,
      _corr: unknown,
      _device: unknown,
      _purpose: unknown,
      fn: (bound: { deviceId: string }) => Promise<unknown>,
    ) => fn({ deviceId: "d1" }),
  ),
}));
vi.mock("../../lib/devices/installation-allowlist.js", () => ({
  validarDestinoDeInstalacao: vi.fn(() => ({ ok: true, host: "192.0.2.10" })),
}));
// Incremento 6 (T1035): gate de alinhamento chama o cliente AWX por padrão —
// mock resolve sempre "template encontrado" para não depender de rede/env.
vi.mock("../../lib/automacao/awx-client.js", () => ({
  clienteAwx: { assertJobTemplateExists: vi.fn(async () => {}) },
}));

import { recordAudit } from "../../lib/audit/writer.js";
import { lancarRollbackForaDaTransacao } from "../../lib/automacao/awx-launch.js";
import { withF2FortiosWriteBinding } from "../../lib/automacao/f2-fortios-write-binding.js";
import { DomainError } from "../../lib/api/session.js";
import { aplicarCallbackAwx, dispararRollbackAutomatico } from "../../lib/automacao/executions.js";
import * as rollbackMod from "../../lib/automacao/rollback.js";
import { dispararRollback } from "../../lib/automacao/rollback.js";
import * as precheckMod from "../../lib/automacao/precheck.js";
import type { ExecutionStatus } from "../../lib/automacao/types.js";
import { validarDestinoDeInstalacao } from "../../lib/devices/installation-allowlist.js";

const audit = vi.mocked(recordAudit);
const launch = vi.mocked(lancarRollbackForaDaTransacao);
const fortiWriteBind = vi.mocked(withF2FortiosWriteBinding);
const allow = vi.mocked(validarDestinoDeInstalacao);

const scope = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "gestor-1",
  principal: { role: "gestor" as const, unitRestriction: [] as const },
};

const janelaAtiva = {
  id: "w1",
  starts_at: new Date("2020-01-01"),
  ends_at: new Date("2099-01-01"),
  justification: "manutencao planejada",
  risk_scope: [] as string[],
  rollback_plan_ref: null,
  created_by: "u1",
  created_at: new Date(),
};

const execOriginal: {
  id: string;
  plan_id: string;
  playbook_id: string;
  window_id: string;
  status: ExecutionStatus;
  correlation_id: string;
  requested_by: string;
  executed_by: string;
  cml_ssh_known_host_entry?: string | null;
} = {
  id: "exec-orig",
  plan_id: "plan-1",
  playbook_id: "pb-1",
  window_id: "w1",
  status: "pos_checagem_falhou",
  correlation_id: "corr-1",
  requested_by: "req-1",
  executed_by: "gestor-1",
};

let execucaoTravada = false;

function txRollback(opts: {
  exec?: typeof execOriginal | null;
  playbook?: {
    id: string;
    active: boolean;
    rollback_declared: boolean;
    rollback_mode: "automatico" | "humano";
    rollback_playbook_id?: string | null;
    slug?: string | null;
  } | null;
  inventoryBinding?: { lab_class: string; inventory_name: string; presente?: boolean } | null;
  compensacao?: { id: string; active: boolean } | null;
  janela?: typeof janelaAtiva | null;
  plan?: { plan_structured: { target: string } } | null;
  sessaoF2?: { id: string } | null;
  knownHostFingerprint?: string | null;
}): postgres.TransactionSql {
  const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = strings.join("?");
    if (q.includes("from automation_execution") && q.includes("where id")) {
      if (q.includes("for update")) execucaoTravada = true;
      return Promise.resolve(opts.exec === null ? [] : [opts.exec ?? execOriginal]);
    }
    if (q.includes("automation_change_window")) {
      return Promise.resolve(opts.janela === null ? [] : [opts.janela ?? janelaAtiva]);
    }
    if (q.includes("automation_playbook")) {
      const origem = opts.playbook === null
        ? null
        : (opts.playbook ?? {
            id: "pb-1",
            active: true,
            rollback_declared: true,
            rollback_mode: "humano",
            rollback_playbook_id: "pb-rb-1",
          });
      const rbId =
        origem && "rollback_playbook_id" in origem && origem.rollback_playbook_id != null
          ? origem.rollback_playbook_id
          : "pb-rb-1";
      // T1225: segunda leitura / precheck da compensação catalogada.
      if (
        origem?.rollback_playbook_id &&
        values.includes(origem.rollback_playbook_id) &&
        origem.id !== origem.rollback_playbook_id
      ) {
        if (opts.compensacao === null) return Promise.resolve([]);
        const comp = opts.compensacao ?? { id: rbId, active: true };
        return Promise.resolve([{
          ...comp,
          slug: "lab-routeros-vlan-rollback",
          command_class: "vlan",
          homologation_status: "homologado",
          lab_only: true,
          content_hash: "b".repeat(64),
          awx_job_template_id: "jt-rb-1",
          rollback_declared: true,
          rollback_mode: "humano",
          rollback_playbook_id: null,
        }]);
      }
      return Promise.resolve(
        origem
          ? [{
              ...origem,
              slug: origem.slug ?? "lab-routeros-vlan",
              command_class: "vlan",
              // Incremento 6 (T1035): homologação/piloto exigidas por runPrecheck.
              homologation_status: "homologado",
              lab_only: true,
              content_hash: "a".repeat(64),
              awx_job_template_id: "jt-1",
            }]
          : [],
      );
    }
    if (q.includes("automation_plan_conflict")) {
      return Promise.resolve([{
        id: "d1",
        name: "rtr-1",
        management_address: "192.0.2.10",
        credential_id: "cred-1",
        platform_id: "cisco_ios_xe",
        validation_state: "validated",
        archived_at: null,
      }]);
    }
    if (q.includes("from automation_plan where")) {
      return Promise.resolve(
        opts.plan === null ? [] : [opts.plan ?? { plan_structured: { target: "rtr-1" } }],
      );
    }
    if (q.includes("from device")) {
      return Promise.resolve([{
        id: "d1",
        name: "rtr-1",
        management_address: "192.0.2.10",
        credential_id: "cred-1",
        platform_id: "cisco_ios_xe",
        validation_state: "validated",
        archived_at: null,
        known_host_fingerprint: opts.knownHostFingerprint ?? null,
      }]);
    }
    if (q.includes("automation_device_backup_evidence")) {
      return Promise.resolve([{ captured_at: new Date() }]);
    }
    if (q.includes("automation_vendor_write_limit")) {
      return Promise.resolve([{ allowed: true }]);
    }
    // Incremento 6 (T1035) — alvo de laboratório + alinhamento de catálogo.
    if (q.includes("automation_f2_cml_iosxe_write_session")) {
      if (!opts.sessaoF2) return Promise.resolve([]);
      return Promise.resolve([opts.sessaoF2]);
    }
    if (q.includes("automation_inventory_binding")) {
      if (opts.inventoryBinding === null) return Promise.resolve([]);
      return Promise.resolve([
        opts.inventoryBinding ?? { lab_class: "simulador_iosxe_vlan", presente: true },
      ]);
    }
    if (q.includes("automation_awx_instance")) {
      return Promise.resolve([{ id: "awx-inst-1" }]);
    }
    if (q.includes("update automation_execution")) return Promise.resolve([{ id: "exec-orig" }]);
    return Promise.resolve([]);
  }) as unknown as postgres.TransactionSql;
  Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });
  return fn;
}

describe("dispararRollback (T960)", () => {
  beforeEach(() => {
    audit.mockReset();
    launch.mockReset();
    fortiWriteBind.mockReset();
    fortiWriteBind.mockImplementation(async (_tx, _escopo, _atorId, _corr, deviceId, fn) =>
      fn({
        deviceId,
        previousCredentialId: "cred-ro",
        writeCredentialId: "cred-write",
        writeAlias: "fortigate-lab-write" as const,
        roAlias: "fortigate-lab-ro" as const,
        previousAlias: "fortigate-lab-ro",
        host: "192.0.2.86",
      }),
    );
    allow.mockReturnValue({ ok: true, host: "192.0.2.10" });
  });

  it("409 invalid_state_transition quando status ≠ pos_checagem_falhou", async () => {
    await expect(
      dispararRollback(
        txRollback({ exec: { ...execOriginal, status: "sucesso" } }),
        scope,
        ator,
        "exec-orig",
        "c-rb",
      ),
    ).rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
  });

  it("409 rollback_indisponivel sem rollback_declared", async () => {
    await expect(
      dispararRollback(
        txRollback({
          playbook: {
            id: "pb-1",
            active: true,
            rollback_declared: false,
            rollback_mode: "humano",
            rollback_playbook_id: "pb-rb-1",
          },
        }),
        scope,
        ator,
        "exec-orig",
        "c-rb",
      ),
    ).rejects.toMatchObject({ status: 409, code: "rollback_indisponivel" });
  });

  it("409 rollback_indisponivel sem rollback_playbook_id (T1225)", async () => {
    await expect(
      dispararRollback(
        txRollback({
          playbook: {
            id: "pb-1",
            active: true,
            rollback_declared: true,
            rollback_mode: "humano",
            rollback_playbook_id: null,
          },
        }),
        scope,
        ator,
        "exec-orig",
        "c-rb",
      ),
    ).rejects.toMatchObject({ status: 409, code: "rollback_indisponivel" });
  });

  it("409 fora_da_janela sem skipWindow", async () => {
    const tx = txRollback({ janela: null });
    await expect(
      dispararRollback(tx, scope, ator, "exec-orig", "c-rb"),
    ).rejects.toMatchObject({ status: 409, code: "fora_da_janela" });
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        params: expect.objectContaining({ reason: "fora_da_janela" }) as Record<string, unknown>,
      }),
    );
  });

  it("202 path: launch compensatório, original rollback_pendente, audita RBAC", async () => {
    launch.mockResolvedValue({
      ok: true,
      executionId: "exec-rb",
      awxJobId: "job-rb",
      status: "rollback_em_execucao",
    });
    execucaoTravada = false;
    const tx = txRollback({});
    const out = await dispararRollback(tx, scope, ator, "exec-orig", "c-rb");
    expect(out).toMatchObject({
      id: "exec-rb",
      playbook_id: "pb-rb-1",
      status: "rollback_em_execucao",
      compensates_execution_id: "exec-orig",
      window_id: "w1",
    });
    expect(launch).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      ator,
      expect.objectContaining({
        playbookId: "pb-rb-1",
        compensatesExecutionId: "exec-orig",
        windowId: "w1",
        extraVars: expect.objectContaining({ rollback: true }) as Record<string, unknown>,
      }),
      {},
    );
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.execution.rollback" }),
    );
    expect(execucaoTravada).toBe(true);
  });

  it("compensação CML reenvia o pin gravado na ida quando o fingerprint confere", async () => {
    const pin = "ab".repeat(32);
    const entrada = `lab ${pin}`;
    launch.mockResolvedValue({
      ok: true,
      executionId: "exec-rb",
      awxJobId: "job-rb",
      status: "rollback_em_execucao",
    });
    const tx = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-cml-iosxe-vlan",
      },
      exec: { ...execOriginal, cml_ssh_known_host_entry: entrada },
      sessaoF2: { id: "sessao-f2" },
      knownHostFingerprint: pin,
    });
    await dispararRollback(tx, scope, ator, "exec-orig", "c-rb");
    expect(launch).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      ator,
      expect.objectContaining({
        extraVars: expect.objectContaining({
          ssh_known_host_entry: entrada,
          state: "absent",
        }) as Record<string, unknown>,
      }),
      {},
    );
  });

  it("recusa o rollback CML sem a linha gravada antes de lançar o job", async () => {
    const pin = "ab".repeat(32);
    const tx = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-cml-iosxe-vlan",
      },
      sessaoF2: { id: "sessao-f2" },
      knownHostFingerprint: pin,
    });
    await expect(dispararRollback(tx, scope, ator, "exec-orig", "c-rb")).rejects.toMatchObject({
      status: 409,
      code: "ssh_known_host_divergente",
    });
    expect(launch).not.toHaveBeenCalled();
  });

  it("não reabre execução que deixou de estar em pos_checagem_falhou", async () => {
    launch.mockResolvedValue({ ok: false, codigo: "invalid_state_transition" });
    await expect(
      dispararRollback(txRollback({}), scope, ator, "exec-orig", "c-rb"),
    ).rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
    expect(audit).not.toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({ action: "automation.execution.rollback" }),
    );
  });

  it("409 rollback_automatico_hw_proibido em modo automatico + binding HW (T1283)", async () => {
    launch.mockResolvedValue({
      ok: true,
      executionId: "exec-rb",
      awxJobId: "job-rb",
      status: "rollback_em_execucao",
    });
    const tx = txRollback({
      inventoryBinding: {
        lab_class: "lab_routeros_vlan",
        inventory_name: "rb5009-lab",
      },
    });
    await expect(
      dispararRollback(tx, scope, ator, "exec-orig", "c-auto", {}, {
        skipWindow: true,
        automatico: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "rollback_automatico_hw_proibido" });
    expect(launch).not.toHaveBeenCalled();
  });

  it("409 rollback_automatico_hw_proibido em modo automatico + slug Forti address_object", async () => {
    const tx = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "automatico",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object-hw",
      },
      inventoryBinding: {
        lab_class: "simulador_iosxe_vlan",
        inventory_name: "sim-iosxe",
      },
    });
    await expect(
      dispararRollback(tx, scope, ator, "exec-orig", "c-auto", {}, {
        skipWindow: true,
        automatico: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "rollback_automatico_hw_proibido" });
    expect(launch).not.toHaveBeenCalled();
  });

  it("409 f2_fortios_sessao_obrigatoria no rollback sem sessão Forti (binding)", async () => {
    const base = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object-hw",
      },
      inventoryBinding: {
        lab_class: "lab_fortios_address_object",
        inventory_name: "lab-fortios-hw",
      },
    });
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([]);
      }
      return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-rb", {}, { skipWindow: true }),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
    expect(fortiWriteBind).not.toHaveBeenCalled();
  });

  it("F2 Forti HW rollback: sessão ok envolve withF2FortiosWriteBinding", async () => {
    const sessaoForti = {
      id: "f2-ftg-rb",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti rollback",
      backup_ref: "bk-lab-1",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const base = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object-hw",
      },
      inventoryBinding: {
        lab_class: "lab_fortios_address_object",
        inventory_name: "lab-fortios-hw",
      },
    });
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    // Pré-check pode falhar por plataforma do mock — bind deve ter sido chamado.
    await expect(
      dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-bind", {}, { skipWindow: true }),
    ).rejects.not.toMatchObject({ code: "f2_fortios_sessao_obrigatoria" });
    expect(fortiWriteBind).toHaveBeenCalledWith(
      fn,
      scope,
      ator.userId,
      "c-ftg-bind",
      "d1",
      expect.any(Function),
    );
  });

  it("F2 Forti HW rollback: falha no bind WRITE ⇒ sem launch AWX (fail-closed)", async () => {
    fortiWriteBind.mockRejectedValueOnce(
      new DomainError(422, "credencial_write_ausente"),
    );
    const sessaoForti = {
      id: "f2-ftg-rb-fail",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti rollback",
      backup_ref: "bk-lab-1",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const base = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object-hw",
      },
      inventoryBinding: {
        lab_class: "lab_fortios_address_object",
        inventory_name: "lab-fortios-hw",
      },
    });
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-fail", {}, { skipWindow: true }),
    ).rejects.toMatchObject({ status: 422, code: "credencial_write_ausente" });
    expect(fortiWriteBind).toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it("F2 Forti HW rollback: device pré-check ≠ early → 409 f2_fortios_device_divergente", async () => {
    const spy = vi.spyOn(precheckMod, "runPrecheck").mockResolvedValue({
      ok: true,
      deviceId: "d-other",
      credentialId: "cred-write",
      managementAddress: "192.0.2.86",
      playbookId: "pb-rb-1",
      precheckResult: { checks: [] },
    });
    const sessaoForti = {
      id: "f2-ftg-rb-div",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti rollback",
      backup_ref: "bk-lab-1",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const base = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object-hw",
      },
      inventoryBinding: {
        lab_class: "lab_fortios_address_object",
        inventory_name: "lab-fortios-hw",
      },
    });
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    try {
      await expect(
        dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-div", {}, { skipWindow: true }),
      ).rejects.toMatchObject({ status: 409, code: "f2_fortios_device_divergente" });
      expect(fortiWriteBind).toHaveBeenCalled();
      expect(launch).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("F2 Forti sim (slug ≠ HW): rollback sem withF2FortiosWriteBinding", async () => {
    const sessaoForti = {
      id: "f2-ftg-sim-rb",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti sim",
      backup_ref: "bk-lab-1",
      device_id: "d1",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const base = txRollback({
      playbook: {
        id: "pb-1",
        active: true,
        rollback_declared: true,
        rollback_mode: "humano",
        rollback_playbook_id: "pb-rb-1",
        slug: "lab-fortios-address-object",
      },
      inventoryBinding: {
        lab_class: "lab_fortios_address_object",
        inventory_name: "lab-fortios-sim",
      },
    });
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown[]>)(
        strings,
        ...values,
      );
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-sim", {}, { skipWindow: true }),
    ).rejects.not.toMatchObject({ code: "f2_fortios_sessao_obrigatoria" });
    expect(fortiWriteBind).not.toHaveBeenCalled();
  });

  it("skipWindow permite rollback sem janela ativa", async () => {
    launch.mockResolvedValue({
      ok: true,
      executionId: "exec-rb",
      awxJobId: "job-rb",
      status: "rollback_em_execucao",
    });
    const out = await dispararRollback(
      txRollback({ janela: null }),
      scope,
      ator,
      "exec-orig",
      "c-auto",
      {},
      { skipWindow: true, automatico: true },
    );
    expect(out.window_id).toBeNull();
    expect(launch).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      ator,
      expect.objectContaining({ windowId: null }),
      {},
    );
    expect(audit).not.toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({ action: "automation.execution.rollback" }),
    );
  });

  it("403 segregacao_funcoes", async () => {
    launch.mockResolvedValue({ ok: false, codigo: "segregacao_funcoes" });
    await expect(
      dispararRollback(txRollback({}), scope, ator, "exec-orig", "c-rb"),
    ).rejects.toMatchObject({ status: 403, code: "segregacao_funcoes" });
  });

  it("409 f2_fortios_sessao_obrigatoria no rollback sem device (slug HW)", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("from automation_execution") && q.includes("where id")) {
        return Promise.resolve([execOriginal]);
      }
      if (q.includes("automation_change_window")) {
        return Promise.resolve([janelaAtiva]);
      }
      if (q.includes("automation_playbook")) {
        const origem = {
          id: "pb-1",
          active: true,
          rollback_declared: true,
          rollback_mode: "humano" as const,
          rollback_playbook_id: "pb-rb-1",
          slug: "lab-fortios-address-object-hw",
        };
        if (values.includes("pb-rb-1")) {
          return Promise.resolve([{
            id: "pb-rb-1",
            active: true,
            slug: "lab-fortios-address-object-hw-rollback",
            command_class: "address_object",
            homologation_status: "homologado",
            lab_only: true,
            content_hash: "b".repeat(64),
            awx_job_template_id: "jt-rb",
            rollback_declared: true,
            rollback_mode: "humano",
            rollback_playbook_id: null,
          }]);
        }
        return Promise.resolve([{
          ...origem,
          command_class: "address_object",
          homologation_status: "homologado",
          lab_only: true,
          content_hash: "a".repeat(64),
          awx_job_template_id: "jt-1",
        }]);
      }
      if (q.includes("from automation_plan where")) {
        return Promise.resolve([{ plan_structured: { target: null } }]);
      }
      // Sem device — gate early por slug HW.
      if (q.includes("automation_plan_conflict") || q.includes("from device")) {
        return Promise.resolve([]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      dispararRollback(fn, scope, ator, "exec-orig", "c-ftg-nod", {}, { skipWindow: true }),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
    expect(fortiWriteBind).not.toHaveBeenCalled();
  });
});

describe("aplicarCallbackAwx auto-rollback (T960)", () => {
  beforeEach(() => {
    audit.mockReset();
    vi.restoreAllMocks();
  });

  function txCallback(opts: {
    exec: Record<string, unknown>;
    playbook?: {
      rollback_declared: boolean;
      rollback_mode: "automatico" | "humano";
      slug?: string;
    };
    user?: {
      role: string;
      unit_restriction: string[];
      user_status?: string;
      org_status?: string;
    };
    hwBinding?: boolean;
  }): postgres.TransactionSql {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_rollback_intent")) {
        if (q.includes("insert into")) return Promise.resolve([{ id: "intent-1" }]);
        if (q.includes("pendente")) return Promise.resolve([{ id: "intent-1" }]);
        return Promise.resolve([]);
      }
      if (q.includes("from automation_execution")) {
        return Promise.resolve([opts.exec]);
      }
      if (q.includes("from automation_plan where")) {
        return Promise.resolve([{ plan_structured: { target: "rb5009-lab" } }]);
      }
      if (q.includes("automation_plan_conflict")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("automation_inventory_binding") && opts.hwBinding) {
        return Promise.resolve([
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      if (q.includes("automation_playbook")) {
        const pb = opts.playbook ?? {
          rollback_declared: true,
          rollback_mode: "automatico" as const,
          slug: "lab-routeros-vlan",
        };
        return Promise.resolve([pb]);
      }
      if (q.includes("from user_membership")) {
        return Promise.resolve([opts.user ?? {
          role: "gestor",
          org_status: "ativa",
          unit_restriction: [],
          user_status: "ativo",
        }]);
      }
      if (q.includes("update automation_execution")) {
        return Promise.resolve([{ id: opts.exec.id }]);
      }
      if (q.includes("update automation_plan")) {
        return Promise.resolve([{ id: "plan-1" }]);
      }
      if (q.includes("update automation")) return Promise.resolve([]);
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

  it("dispara auto-rollback após pos_checagem_falhou quando automatico", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback").mockResolvedValue({
      id: "exec-rb",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      window_id: null,
      status: "rollback_em_execucao",
      awx_job_id: "job-rb",
      correlation_id: "c-auto",
      compensates_execution_id: "exec-orig",
    });
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    const tx = txCallback({ exec });
    let abertas = 0;
    const db = {
      begin: async <T>(fn: (inner: postgres.TransactionSql) => Promise<T>) => {
        abertas += 1;
        try {
          return await fn(tx);
        } finally {
          abertas -= 1;
        }
      },
    };
    spy.mockImplementation(() => {
      expect(abertas).toBe(0);
      return Promise.resolve({
        id: "exec-rb",
        plan_id: "plan-1",
        playbook_id: "pb-1",
        window_id: null,
        status: "rollback_em_execucao" as const,
        awx_job_id: "job-rb",
        correlation_id: "c-auto",
        compensates_execution_id: "exec-orig",
      });
    });
    const pendente = await db.begin((inner) =>
      aplicarCallbackAwx(
        inner,
        scope,
        { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
      ),
    );
    expect(spy).not.toHaveBeenCalled();
    expect(pendente).not.toBeNull();
    await dispararRollbackAutomatico(db, pendente!);
    expect(spy).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({ userId: "gestor-1" }),
      "exec-orig",
      "corr-1:auto-rollback",
      {},
      { skipWindow: true, automatico: true },
    );
  });

  it("não dispara auto-rollback em HW (T1283)", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback");
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-hw",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    await aplicarCallbackAwx(
      txCallback({ exec, hwBinding: true }),
      scope,
      { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
    );
    expect(spy).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        params: expect.objectContaining({
          reason: "rollback_automatico_hw_proibido",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("não dispara auto-rollback quando rollback_mode humano", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback");
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    await aplicarCallbackAwx(
      txCallback({
        exec,
        playbook: { rollback_declared: true, rollback_mode: "humano" },
      }),
      scope,
      { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("recusa do auto-rollback não apaga o callback já confirmado", async () => {
    vi.spyOn(rollbackMod, "dispararRollback").mockRejectedValue(
      new DomainError(409, "fora_da_janela"),
    );
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    let status = exec.status;
    const tx = txCallback({ exec });
    const original = tx as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>;
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("update automation_execution") && q.includes("set status")) {
        status = String(values[0]);
      }
      if (q.includes("set_config")) {
        expect(values).toContain("org-1");
        expect(values).toContain("env-1");
      }
      return original(strings, ...values);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, tx, {
      savepoint: (a: unknown, b?: unknown) => {
        const cb = typeof a === "function" ? a : b;
        return (cb as (sql: postgres.TransactionSql) => Promise<unknown>)(fn);
      },
    });
    const db = {
      begin: async <T>(run: (inner: postgres.TransactionSql) => Promise<T>) => run(fn),
    };
    const pendente = await db.begin((inner) =>
      aplicarCallbackAwx(
        inner,
        scope,
        { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
      ),
    );
    expect(status).toBe("pos_checagem_falhou");
    await dispararRollbackAutomatico(db, pendente!);
    expect(status).toBe("pos_checagem_falhou");
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        outcome: "negado",
        params: expect.objectContaining({
          reason: "fora_da_janela",
          correlation_id: "corr-1",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("propaga erro que não é DomainError no auto-rollback", async () => {
    vi.spyOn(rollbackMod, "dispararRollback").mockRejectedValue(new Error("boom"));
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    const tx = txCallback({ exec });
    const db = {
      begin: async <T>(run: (inner: postgres.TransactionSql) => Promise<T>) => run(tx),
    };
    const pendente = await db.begin((inner) =>
      aplicarCallbackAwx(
        inner,
        scope,
        { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
      ),
    );
    await expect(
      dispararRollbackAutomatico(db, pendente!),
    ).rejects.toThrow("boom");
  });

  it("callback repetido depois do rollback não dispara outro launch", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback").mockResolvedValue({
      id: "exec-rb",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      window_id: null,
      status: "rollback_em_execucao",
      awx_job_id: "job-rb",
      correlation_id: "c-auto",
      compensates_execution_id: "exec-orig",
    });
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    const tx = txCallback({ exec });
    const db = {
      begin: async <T>(run: (inner: postgres.TransactionSql) => Promise<T>) => run(tx),
    };
    const corpo = {
      execution_id: "exec-orig",
      awx_job_id: "job-1",
      status: "pos_checagem_falhou" as const,
    };
    const primeiro = await db.begin((inner) => aplicarCallbackAwx(inner, scope, corpo));
    await dispararRollbackAutomatico(db, primeiro!);
    exec.status = "rollback_pendente";
    await expect(db.begin((inner) => aplicarCallbackAwx(inner, scope, corpo))).rejects.toBeInstanceOf(
      DomainError,
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("callback tardio não reabre execução já concluída", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback");
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "sucesso",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    await expect(
      aplicarCallbackAwx(
        txCallback({ exec }),
        scope,
        { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
      ),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("audita quando o principal do auto-rollback não resolve", async () => {
    const spy = vi.spyOn(rollbackMod, "dispararRollback");
    const exec = {
      id: "exec-orig",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "em_execucao",
      awx_job_id: "job-1",
      correlation_id: "corr-1",
      executed_by: "gestor-1",
      compensates_execution_id: null,
    };
    await aplicarCallbackAwx(
      txCallback({
        exec,
        user: { role: "gestor", unit_restriction: [], user_status: "suspenso", org_status: "ativa" },
      }),
      scope,
      { execution_id: "exec-orig", awx_job_id: "job-1", status: "pos_checagem_falhou" },
    );
    expect(spy).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        outcome: "negado",
        params: expect.objectContaining({ reason: "sem_acesso_ao_par" }) as Record<string, unknown>,
      }),
    );
  });

  it("audita automation.rollback.completed e sincroniza original", async () => {
    const exec = {
      id: "exec-rb",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "rollback_em_execucao",
      awx_job_id: "job-rb",
      correlation_id: "corr-rb",
      executed_by: "gestor-1",
      compensates_execution_id: "exec-orig",
    };
    const tx = txCallback({ exec });
    await aplicarCallbackAwx(
      tx,
      scope,
      { execution_id: "exec-rb", awx_job_id: "job-rb", status: "rollback_concluido" },
    );
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.rollback.completed" }),
    );
  });

  it("sucesso do controlador numa compensação vira rollback e não executa o plano", async () => {
    const exec = {
      id: "exec-rb",
      plan_id: "plan-1",
      playbook_id: "pb-1",
      status: "rollback_em_execucao",
      awx_job_id: "job-rb",
      correlation_id: "corr-rb",
      executed_by: "gestor-1",
      compensates_execution_id: "exec-orig",
    };
    const gravados: string[] = [];
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("from automation_execution")) return Promise.resolve([exec]);
      if (q.includes("update automation_plan")) {
        gravados.push(`plano:${String(values[0])}`);
        return Promise.resolve([]);
      }
      if (q.includes("update automation_execution")) {
        gravados.push(`exec:${String(values[0])}`);
        return Promise.resolve([{ id: "exec-rb" }]);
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

    await aplicarCallbackAwx(
      fn,
      scope,
      { execution_id: "exec-rb", awx_job_id: "job-rb", status: "sucesso" },
    );

    expect(gravados).toContain("exec:rollback_concluido");
    expect(gravados.some((g) => g.startsWith("plano:"))).toBe(false);
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({ action: "automation.rollback.completed" }),
    );
  });
});
