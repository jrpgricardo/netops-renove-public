import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";

vi.mock("../../lib/audit/writer.js", () => ({ recordAudit: vi.fn() }));
vi.mock("../../lib/automacao/awx-launch.js", () => ({
  lancarExecucaoForaDaTransacao: vi.fn(),
}));
vi.mock("../../lib/automacao/f2-fortios-write-binding.js", () => ({
  withF2FortiosWriteBinding: vi.fn(),
  restoreFortiNaoPodeConfirmar: () => false,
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
import { lancarExecucaoForaDaTransacao } from "../../lib/automacao/awx-launch.js";
import { withF2FortiosWriteBinding } from "../../lib/automacao/f2-fortios-write-binding.js";
import { executePlan } from "../../lib/automacao/execute.js";
import {
  temBackupRecente,
  runPrecheck,
  precheckToDomainError,
} from "../../lib/automacao/precheck.js";
import * as precheckMod from "../../lib/automacao/precheck.js";
import { createWindow, findActiveWindow, listWindows } from "../../lib/automacao/windows.js";
import {
  cancelExecution,
  getExecution,
  listExecutions,
  applyPostcheck,
  toExecutionResponse,
} from "../../lib/automacao/serialize.js";
import { toPlanResponse } from "../../lib/automacao/plans.js";
import { DomainError } from "../../lib/api/session.js";
import { validarDestinoDeInstalacao } from "../../lib/devices/installation-allowlist.js";

const audit = vi.mocked(recordAudit);
const launch = vi.mocked(lancarExecucaoForaDaTransacao);
const fortiWriteBind = vi.mocked(withF2FortiosWriteBinding);
const allow = vi.mocked(validarDestinoDeInstalacao);

const scope = { orgId: "org-1", environmentId: "env-1" };
const ator = {
  userId: "gestor-1",
  principal: { role: "gestor" as const, unitRestriction: [] as const },
};

const basePlan = {
  id: "plan-1",
  status: "aprovado" as const,
  intent_text: "segredo-intencao",
  plan_structured: {
    target: "rtr-1",
    action: "vlan",
    parameters: {},
    impact_summary: "x",
    estimated_risk: "low" as const,
  },
  impact_summary: null,
  conflict_count: 0,
  has_blocking_conflicts: false,
  conflicts: [],
  created_by: "req-1",
  approved_by: "gestor-1",
  sod_policy: "strict" as const,
  preview_hash: "h",
  expires_at: null,
  created_at: new Date(),
  updated_at: new Date(),
};

describe("toPlanResponse B-027", () => {
  it("omite intent_text para leitor", () => {
    const out = toPlanResponse(basePlan, "leitor");
    expect(out).not.toHaveProperty("intent_text");
  });
  it("mantém intent_text para gestor", () => {
    expect(toPlanResponse(basePlan, "gestor")).toHaveProperty("intent_text", "segredo-intencao");
  });
});

describe("janelas", () => {
  it("recusa justificativa curta", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      createWindow(tx, scope, "u1", {
        starts_at: new Date("2026-01-01T10:00:00Z"),
        ends_at: new Date("2026-01-01T12:00:00Z"),
        justification: "x",
      }, "c1"),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });
  });

  it("recusa ends_at ≤ starts_at", async () => {
    const tx = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    await expect(
      createWindow(tx, scope, "u1", {
        starts_at: new Date("2026-01-01T12:00:00Z"),
        ends_at: new Date("2026-01-01T10:00:00Z"),
        justification: "janela valida",
      }, "c1"),
    ).rejects.toMatchObject({ code: "requisicao_malformada" });
  });

  it("createWindow persiste e audita", async () => {
    audit.mockClear();
    const row = {
      id: "w1",
      starts_at: new Date("2026-01-01T10:00:00Z"),
      ends_at: new Date("2026-01-01T12:00:00Z"),
      justification: "janela valida",
      risk_scope: [] as string[],
      rollback_plan_ref: null,
      created_by: "u1",
      created_at: new Date(),
    };
    const tx = (() => Promise.resolve([row])) as unknown as postgres.TransactionSql;
    const out = await createWindow(tx, scope, "u1", {
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      justification: "janela valida",
    }, "c-win");
    expect(out.id).toBe("w1");
    expect(audit).toHaveBeenCalledWith(
      tx, scope,
      expect.objectContaining({ action: "automation.window.created" }),
    );
  });

  it("listWindows devolve itens", async () => {
    const tx = (() => Promise.resolve([{ id: "w1" }])) as unknown as postgres.TransactionSql;
    expect(await listWindows(tx)).toEqual({ items: [{ id: "w1" }] });
  });

  it("findActiveWindow null fora do período", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      void strings;
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    expect(await findActiveWindow(tx, "w1", new Date("2026-06-01T00:00:00Z"))).toBeNull();
  });

  it("findActiveWindow sem id usa janela corrente", async () => {
    const row = { id: "w-auto", starts_at: new Date(), ends_at: new Date() };
    const tx = (() => Promise.resolve([row])) as unknown as postgres.TransactionSql;
    expect(await findActiveWindow(tx, null)).toEqual(row);
  });
});

describe("precheck", () => {
  beforeEach(() => {
    allow.mockReset();
    allow.mockReturnValue({ ok: true, host: "192.0.2.10" });
  });

  function txPre(opts: {
    playbook?: Record<string, unknown> | null;
    device?: Record<string, unknown> | null;
    backup?: boolean;
    vendorLimit?: { allowed: boolean } | null;
  }): postgres.TransactionSql {
    return ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("automation_playbook")) {
        return Promise.resolve(opts.playbook === null ? [] : [opts.playbook ?? {
          id: "pb-1", active: true, command_class: "vlan",
          // Incremento 6 (T1035): homologação/piloto exigidas por runPrecheck.
          homologation_status: "homologado", lab_only: true,
          content_hash: "a".repeat(64), awx_job_template_id: "jt-1",
        }]);
      }
      if (q.includes("automation_plan_conflict") || q.includes("from device")) {
        return Promise.resolve(opts.device === null ? [] : [opts.device ?? {
          id: "d1", name: "rtr", management_address: "192.0.2.10",
          credential_id: "cred-1", platform_id: "cisco_ios_xe",
          validation_state: "validated", archived_at: null,
        }]);
      }
      if (q.includes("automation_device_backup_evidence")) {
        return Promise.resolve(opts.backup === false ? [] : [{ captured_at: new Date() }]);
      }
      if (q.includes("automation_vendor_write_limit")) {
        if (opts.vendorLimit === null) return Promise.resolve([]);
        return Promise.resolve([opts.vendorLimit ?? { allowed: true }]);
      }
      // Incremento 6 (T1035) — alvo de laboratório + alinhamento de catálogo.
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "simulador_iosxe_vlan", presente: true }]);
      }
      if (q.includes("automation_awx_instance")) {
        return Promise.resolve([{ id: "awx-inst-1" }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
  }

  it("backup_ausente quando evidência vazia", async () => {
    const r = await runPrecheck(txPre({ backup: false }), scope, "plan-1", "pb-1", "rtr");
    expect(r).toEqual({ ok: false, codigo: "backup_ausente" });
  });

  it("playbook_nao_catalogado", async () => {
    const r = await runPrecheck(txPre({ playbook: null }), scope, "p", "pb", null);
    expect(r).toEqual({ ok: false, codigo: "playbook_nao_catalogado" });
  });

  it("playbook_inativo", async () => {
    const r = await runPrecheck(txPre({ playbook: { id: "pb", active: false } }), scope, "p", "pb", null);
    expect(r).toEqual({ ok: false, codigo: "playbook_inativo" });
  });

  it("dispositivo_nao_encontrado", async () => {
    const r = await runPrecheck(txPre({ device: null }), scope, "p", "pb", null);
    expect(r).toEqual({ ok: false, codigo: "dispositivo_nao_encontrado" });
  });

  it("alvo_fora_da_faixa se validation_state ≠ validated", async () => {
    const r = await runPrecheck(txPre({
      device: {
        id: "d1", name: "rtr", management_address: "192.0.2.10",
        credential_id: "c", validation_state: "stale", archived_at: null,
      },
    }), scope, "p", "pb", "rtr");
    expect(r).toEqual({ ok: false, codigo: "alvo_fora_da_faixa" });
  });

  it("credencial_ausente", async () => {
    const r = await runPrecheck(txPre({
      device: {
        id: "d1", name: "rtr", management_address: "192.0.2.10",
        credential_id: null, validation_state: "validated", archived_at: null,
      },
    }), scope, "p", "pb", "rtr");
    expect(r).toEqual({ ok: false, codigo: "credencial_ausente" });
  });

  it("allowlist_vazia", async () => {
    allow.mockReturnValue({ ok: false, motivo: "allowlist_vazia" });
    const r = await runPrecheck(txPre({}), scope, "p", "pb", "rtr");
    expect(r).toEqual({ ok: false, codigo: "allowlist_vazia" });
  });

  it("ok com playbook+allowlist+backup", async () => {
    const r = await runPrecheck(txPre({}), scope, "p", "pb", "rtr");
    expect(r).toMatchObject({ ok: true, deviceId: "d1", credentialId: "cred-1" });
  });

  it("precheckToDomainError mapeia códigos", () => {
    expect(precheckToDomainError("backup_ausente")).toMatchObject({ status: 409, code: "backup_ausente" });
    expect(precheckToDomainError("dispositivo_nao_encontrado")).toMatchObject({ status: 404 });
    expect(precheckToDomainError("desconhecido")).toMatchObject({ status: 409, code: "desconhecido" });
    expect(precheckToDomainError("pos_checagem_divergente_routeros_vlan")).toMatchObject({
      status: 409,
      code: "pos_checagem_divergente_routeros_vlan",
    });
  });

  it("temBackupRecente true com linha", async () => {
    const tx = (() => Promise.resolve([{ captured_at: new Date() }])) as unknown as postgres.TransactionSql;
    expect(await temBackupRecente(tx, "d1")).toBe(true);
  });
});

describe("executePlan", () => {
  beforeEach(() => {
    audit.mockReset();
    launch.mockReset();
    fortiWriteBind.mockReset();
    // Default: trap transparente (bind ok → fn → “restore” implícito no mock).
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

  function banco(tx: postgres.TransactionSql) {
    return {
      begin: async <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) => fn(tx),
    } as unknown as postgres.Sql;
  }

  let planoForUpdate = false;

  function txOk(): postgres.TransactionSql {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("from automation_plan") && !q.includes("conflict") && q.includes("for update")) {
        planoForUpdate = true;
      }
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{ id: "plan-1", status: "aprovado", plan_structured: basePlan.plan_structured }]);
      }
      if (q.includes("automation_playbook")) {
        return Promise.resolve([{
          id: "pb-1", active: true, command_class: "vlan",
          homologation_status: "homologado", lab_only: true,
          content_hash: "a".repeat(64), awx_job_template_id: "jt-1",
        }]);
      }
      if (q.includes("automation_plan_conflict") || q.includes("from device")) {
        return Promise.resolve([{
          id: "d1", name: "rtr-1", management_address: "192.0.2.10",
          credential_id: "cred-1", platform_id: "cisco_ios_xe",
          validation_state: "validated", archived_at: null,
        }]);
      }
      if (q.includes("automation_device_backup_evidence")) {
        return Promise.resolve([{ captured_at: new Date() }]);
      }
      if (q.includes("automation_vendor_write_limit")) {
        return Promise.resolve([{ allowed: true }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "simulador_iosxe_vlan", presente: true }]);
      }
      if (q.includes("automation_awx_instance")) {
        return Promise.resolve([{ id: "awx-inst-1" }]);
      }
      if (q.includes("update automation_execution")) return Promise.resolve([]);
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, {
      unsafe: (s: string) => s,
      json: (v: unknown) => v,
    });
    return fn;
  }

  it("409 fora_da_janela", async () => {
    const tx = ((strings: TemplateStringsArray) => {
      void strings;
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    await expect(
      executePlan(banco(tx), scope, ator, { planId: "plan-1", playbookId: "pb-1", windowId: null }, "c1"),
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

  it("403 segregacao_funcoes quando launch nega", async () => {
    launch.mockResolvedValue({ ok: false, codigo: "segregacao_funcoes" });
    await expect(
      executePlan(banco(txOk()), scope, ator, { planId: "plan-1", playbookId: "pb-1", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 403, code: "segregacao_funcoes" });
  });

  it("202 path quando launch ok", async () => {
    launch.mockResolvedValue({
      ok: true, executionId: "exec-1", awxJobId: "job-9", status: "em_execucao",
    });
    planoForUpdate = false;
    const out = await executePlan(
      banco(txOk()), scope, ator,
      { planId: "plan-1", playbookId: "pb-1", windowId: "w1" },
      "c1",
    );
    expect(out).toMatchObject({ id: "exec-1", status: "em_execucao", awx_job_id: "job-9" });
    expect(planoForUpdate).toBe(true);
  });

  it("não aplica intento do pedido por cima do plano aprovado", async () => {
    launch.mockResolvedValue({
      ok: true, executionId: "exec-1", awxJobId: "job-9", status: "em_execucao",
    });
    const original = basePlan.plan_structured.parameters;
    basePlan.plan_structured.parameters = { vlan_id: 3001, tagged: ["ether2"] };
    try {
      await executePlan(
        banco(txOk()),
        scope,
        ator,
        {
          planId: "plan-1",
          playbookId: "pb-1",
          windowId: "w1",
          parameters: {
            vlan_id: 3008,
            state: "absent",
            subnet: "198.51.100.9/32",
            tagged: ["ether9"],
            ssh_known_host_entry: "forjado",
            fortios_tls_validate: true,
            correlation_id: "cliente",
          },
        },
        "c1",
      );
    } finally {
      basePlan.plan_structured.parameters = original;
    }
    const extra = launch.mock.calls[0]?.[3]?.extraVars as Record<string, unknown>;
    expect(extra.vlan_id).toBe(3001);
    expect(extra.tagged).toEqual(["ether2"]);
    expect(extra.target).toBe("192.0.2.10");
    expect(extra.device_id).toBe("d1");
    expect(extra.routeros_tls_validate).toBe(false);
    expect(extra).not.toHaveProperty("state");
    expect(extra).not.toHaveProperty("subnet");
    expect(extra).not.toHaveProperty("ssh_known_host_entry");
    expect(extra).not.toHaveProperty("fortios_tls_validate");
    expect(extra).not.toHaveProperty("correlation_id");
  });

  it("fail-closed motor_indisponivel", async () => {
    launch.mockResolvedValue({ ok: false, codigo: "motor_indisponivel" });
    await expect(
      executePlan(banco(txOk()), scope, ator, { planId: "plan-1", playbookId: "pb-1", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ code: "motor_indisponivel" });
  });

  it("T1265: HW RouterOS VLAN sem sessão → 409 sessao_escrita_nao_autorizada", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{ id: "plan-1", status: "aprovado", plan_structured: basePlan.plan_structured }]);
      }
      // Gate T1265: device via conflito ou nome.
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" }]);
      }
      if (q.includes("automation_sc134_write_session")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-1", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "sessao_escrita_nao_autorizada" });
    expect(launch).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        params: expect.objectContaining({ reason: "sessao_escrita_nao_autorizada" }) as Record<string, unknown>,
      }),
    );
  });

  it("duas classes ativas no mesmo device → 409 binding_lab_ambiguo sem launch", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{ id: "plan-1", status: "aprovado", plan_structured: basePlan.plan_structured }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-hw" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_cml_iosxe_vlan", inventory_name: "cml-lab" },
          { lab_class: "lab_routeros_vlan", inventory_name: "rb5009-lab" },
        ]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-1", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "binding_lab_ambiguo" });
    expect(launch).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        outcome: "negado",
        params: expect.objectContaining({
          reason: "binding_lab_ambiguo",
          correlation_id: "c1",
        }) as Record<string, unknown>,
      }),
    );
  });

  it("F2 CML: slug HW sem sessão → 409 f2_cml_iosxe_sessao_obrigatoria", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: { ...basePlan.plan_structured, target: "iosxe-ro-lab" },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-cml-iosxe-vlan" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-iosxe" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-iosxe" }]);
      }
      // Binding NÃO é lab_cml_iosxe_vlan — o deny deve vir do slug.
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan", inventory_name: "lab-routeros-hw" }]);
      }
      if (q.includes("automation_f2_cml_iosxe_write_session")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-cml", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "f2_cml_iosxe_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied_lab",
        params: expect.objectContaining({ reason: "f2_cml_iosxe_sessao_obrigatoria" }) as Record<string, unknown>,
      }),
    );
  });

  it("F2 CML: lab_class CML com sessão ativa passa o gate F2 (pré-check pode seguir)", async () => {
    const sessaoF2 = {
      id: "f2-s1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 lab",
      backup_ref: null,
      device_id: "d-cml",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: { ...basePlan.plan_structured, target: "cml-iosxe" },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-cml-iosxe-vlan" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-cml" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-cml" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_cml_iosxe_vlan", inventory_name: "lab-cml-iosxe-hw" }]);
      }
      if (q.includes("automation_f2_cml_iosxe_write_session")) {
        return Promise.resolve([sessaoF2]);
      }
      // Pré-check / launch — devolver vazio força falha pós-gate; assertamos só que não foi f2 deny.
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-cml", windowId: "w1" }, "c1"),
    ).rejects.not.toMatchObject({ code: "f2_cml_iosxe_sessao_obrigatoria" });
  });

  it("F2 Forti: slug HW address_object sem sessão → 409 f2_fortios_sessao_obrigatoria", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: { ...basePlan.plan_structured, target: "fortigate-lab" },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object-hw" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      // Binding ≠ lab_fortios — deny deve vir do slug HW.
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([{ lab_class: "lab_routeros_vlan", inventory_name: "lab-routeros-hw" }]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
    expect(fortiWriteBind).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied_lab",
        params: expect.objectContaining({ reason: "f2_fortios_sessao_obrigatoria" }) as Record<string, unknown>,
      }),
    );
  });

  it("F2 Forti: lab_class address_object sem sessão → 409 f2_fortios_sessao_obrigatoria", async () => {
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: { ...basePlan.plan_structured, target: "fortigate-lab" },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object-sim" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-hw" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
    expect(fortiWriteBind).not.toHaveBeenCalled();
  });

  it("F2 Forti: lab_class com sessão ativa passa o gate Forti (pré-check pode seguir)", async () => {
    const sessaoForti = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti lab",
      backup_ref: "bk-lab-1",
      device_id: "d-ftg",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: {
            ...basePlan.plan_structured,
            target: "fortigate-lab",
            parameters: {
              name: "netops-lab-addr1",
              state: "present",
              subnet: "203.0.113.10/32",
            },
          },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object-hw" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-hw" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.not.toMatchObject({ code: "f2_fortios_sessao_obrigatoria" });
    expect(fortiWriteBind).toHaveBeenCalledWith(
      fn,
      scope,
      ator.userId,
      "c1",
      "d-ftg",
      expect.any(Function),
    );
  });

  it("F2 Forti HW: falha no bind WRITE ⇒ sem launch AWX (fail-closed)", async () => {
    fortiWriteBind.mockRejectedValueOnce(
      new DomainError(422, "credencial_write_ausente"),
    );
    const sessaoForti = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti lab",
      backup_ref: "bk-lab-1",
      device_id: "d-ftg",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: {
            ...basePlan.plan_structured,
            target: "fortigate-lab",
            parameters: {
              name: "netops-lab-addr1",
              state: "present",
              subnet: "203.0.113.10/32",
            },
          },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object-hw" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-hw" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_write_ausente" });
    expect(fortiWriteBind).toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.execution.denied",
        outcome: "negado",
        params: expect.objectContaining({ reason: "f2_fortios_write_ausente" }) as Record<string, unknown>,
      }),
    );
  });

  it("F2 Forti sim (slug ≠ HW): sessão ok sem withF2FortiosWriteBinding", async () => {
    // lab_class exige sessão; slug sim não exige WRITE bind no execute.
    const sessaoForti = {
      id: "f2-ftg-sim",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti sim",
      backup_ref: "bk-lab-1",
      device_id: "d-ftg",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: {
            ...basePlan.plan_structured,
            target: "fortigate-lab",
            parameters: {
              name: "netops-lab-addr1",
              state: "present",
              subnet: "203.0.113.10/32",
            },
          },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-sim" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.not.toMatchObject({ code: "f2_fortios_sessao_obrigatoria" });
    expect(fortiWriteBind).not.toHaveBeenCalled();
  });

  it("F2 Forti: sim slug sem device early + binding pós-precheck sem sessão → 409", async () => {
    // Sim slug NÃO exige sessão no early gate; device só resolve no pré-check
    // com lab_class Forti → 2ª linha pós-precheck deve negar.
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: {
            target: "fortigate-lab",
            action: "address_object",
            parameters: {
              name: "netops-lab-addr1",
              state: "present",
              subnet: "203.0.113.10/32",
            },
            impact_summary: "x",
            estimated_risk: "low",
          },
        }]);
      }
      if (q.includes("select slug from automation_playbook") && !q.includes("homologation")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object" }]);
      }
      if (q.includes("automation_playbook")) {
        return Promise.resolve([{
          id: "pb-ftg",
          active: true,
          command_class: "address_object",
          slug: "lab-fortios-address-object",
          homologation_status: "homologado",
          lab_only: true,
          content_hash: "a".repeat(64),
          awx_job_template_id: "jt-1",
        }]);
      }
      // Early device resolve: vazio → sem gate early por binding.
      if (q.includes("automation_plan_conflict")) {
        return Promise.resolve([]);
      }
      if (q.includes("or management_address") || q.includes("from device")) {
        return Promise.resolve([{
          id: "d-ftg",
          name: "fortigate-lab",
          management_address: "192.0.2.86",
          credential_id: "cred-ro",
          platform_id: "fortios",
          validation_state: "validated",
          archived_at: null,
          tags: [],
        }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-hw" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([]);
      }
      if (q.includes("automation_device_backup_evidence")) {
        return Promise.resolve([{ captured_at: new Date() }]);
      }
      if (q.includes("automation_vendor_write_limit")) {
        return Promise.resolve([{ allowed: true }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    await expect(
      executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
    ).rejects.toMatchObject({ status: 409, code: "f2_fortios_sessao_obrigatoria" });
    expect(launch).not.toHaveBeenCalled();
  });

  it("F2 Forti HW: device pré-check ≠ early → 409 f2_fortios_device_divergente", async () => {
    const spy = vi.spyOn(precheckMod, "runPrecheck").mockResolvedValue({
      ok: true,
      deviceId: "d-other",
      credentialId: "cred-write",
      managementAddress: "192.0.2.86",
      playbookId: "pb-ftg",
      precheckResult: { checks: [] },
    });
    const sessaoForti = {
      id: "f2-ftg-1",
      starts_at: new Date("2020-01-01"),
      ends_at: new Date("2099-01-01"),
      status: "ativa" as const,
      authorized_by: "pm",
      justification: "f2 forti lab",
      backup_ref: "bk-lab-1",
      device_id: "d-ftg",
      created_at: new Date(),
      revoked_at: null,
      revoked_by: null,
    };
    const fn = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      void values;
      const q = strings.join("?");
      if (q.includes("automation_change_window")) {
        return Promise.resolve([{
          id: "w1", starts_at: new Date("2020-01-01"), ends_at: new Date("2099-01-01"),
          justification: "manutencao planejada", risk_scope: [], rollback_plan_ref: null,
          created_by: "u", created_at: new Date(),
        }]);
      }
      if (q.includes("from automation_plan") && !q.includes("conflict")) {
        return Promise.resolve([{
          id: "plan-1",
          status: "aprovado",
          plan_structured: {
            ...basePlan.plan_structured,
            target: "fortigate-lab",
            parameters: {
              name: "netops-lab-addr1",
              state: "present",
              subnet: "203.0.113.10/32",
            },
          },
        }]);
      }
      if (q.includes("select slug from automation_playbook")) {
        return Promise.resolve([{ slug: "lab-fortios-address-object-hw" }]);
      }
      if (q.includes("automation_plan_conflict") || (q.includes("from device") && q.includes("c.device_id"))) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("or management_address")) {
        return Promise.resolve([{ id: "d-ftg" }]);
      }
      if (q.includes("automation_inventory_binding")) {
        return Promise.resolve([
          { lab_class: "lab_fortios_address_object", inventory_name: "lab-fortios-hw" },
        ]);
      }
      if (q.includes("automation_f2_fortios_write_session")) {
        return Promise.resolve([sessaoForti]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    try {
      await expect(
        executePlan(banco(fn), scope, ator, { planId: "plan-1", playbookId: "pb-ftg", windowId: "w1" }, "c1"),
      ).rejects.toMatchObject({ status: 409, code: "f2_fortios_device_divergente" });
      expect(fortiWriteBind).toHaveBeenCalled();
      expect(launch).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("cancelExecution", () => {
  beforeEach(() => audit.mockReset());

  const baseExec = {
    id: "exec-1", plan_id: "plan-1", playbook_id: "pb-1", window_id: "w1",
    status: "em_execucao", awx_job_id: "j1", correlation_id: "c1",
    compensates_execution_id: null, requested_by: "r", executed_by: "g",
    precheck_result: null, postcheck_result: null, partial_targets: null,
    started_at: new Date(), finished_at: null, timeout_at: new Date(),
    created_at: new Date(), updated_at: new Date(),
  };

  it("cancela e audita", async () => {
    let status = "em_execucao";
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_execution")) {
        status = "cancelado";
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (q.includes("automation_execution")) {
        return Promise.resolve([{ ...baseExec, status }]);
      }
      if (q.includes("update automation_plan")) return Promise.resolve([{ id: "plan-1" }]);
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

    const out = await cancelExecution(fn, scope, "gestor-1", "exec-1", "abort", "c1");
    expect(out.status).toBe("cancelado");
    expect(audit).toHaveBeenCalledWith(
      fn, scope,
      expect.objectContaining({ action: "automation.execution.cancelled" }),
    );
  });

  it("update que perde a corrida com o callback não cancela o plano", async () => {
    const planos: string[] = [];
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_plan")) {
        planos.push("plano");
        return Promise.resolve([]);
      }
      if (q.includes("update automation_execution")) return Promise.resolve([]);
      if (q.includes("automation_execution")) {
        return Promise.resolve([baseExec]);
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
    await expect(cancelExecution(fn, scope, "gestor-1", "exec-1", "abort", "c1"))
      .rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
    expect(planos).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
  });

  it("plano já terminal não vira 500 no cancelamento", async () => {
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("update automation_plan")) return Promise.resolve([]);
      if (q.includes("update automation_execution")) return Promise.resolve([{ id: "exec-1" }]);
      if (q.includes("automation_execution")) return Promise.resolve([baseExec]);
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
    await expect(cancelExecution(fn, scope, "gestor-1", "exec-1", "abort", "c1"))
      .rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
    expect(audit).not.toHaveBeenCalled();
  });

  it("cancelar compensação em rollback_em_execucao vira rollback_falhou", async () => {
    const gravados: string[] = [];
    let status = "rollback_em_execucao";
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("update automation_plan")) {
        gravados.push("plano");
        return Promise.resolve([{ id: "plan-1" }]);
      }
      if (q.includes("update automation_execution")) {
        const statusSql = q.includes("rollback_falhou") ? "rollback_falhou" : "cancelado";
        gravados.push(`${statusSql}:${String(vals[0])}`);
        if (String(vals[0]) === "exec-1") status = statusSql;
        return Promise.resolve([{ id: "exec-1" }]);
      }
      if (q.includes("automation_execution")) {
        return Promise.resolve([{
          ...baseExec,
          status,
          compensates_execution_id: "exec-orig",
        }]);
      }
      return Promise.resolve([]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });

    const out = await cancelExecution(fn, scope, "gestor-1", "exec-1", "abort", "c1");
    expect(out.status).toBe("rollback_falhou");
    expect(gravados).toContain("rollback_falhou:exec-1");
    expect(gravados).toContain("rollback_falhou:exec-orig");
    expect(gravados).not.toContain("plano");
    expect(audit).toHaveBeenCalledWith(
      fn,
      scope,
      expect.objectContaining({
        action: "automation.rollback.completed",
        outcome: "falha",
      }),
    );
  });

  it("recusa terminal", async () => {
    const fn = (() => Promise.resolve([{
      ...baseExec, status: "sucesso",
    }])) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s });
    await expect(cancelExecution(fn, scope, "g", "exec-1", undefined, "c"))
      .rejects.toBeInstanceOf(DomainError);
  });

  it("recusa cancelar rollback em curso", async () => {
    const fn = (() => Promise.resolve([{
      ...baseExec, status: "rollback_em_execucao",
    }])) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s });
    await expect(cancelExecution(fn, scope, "g", "exec-1", undefined, "c"))
      .rejects.toMatchObject({ status: 409, code: "invalid_state_transition" });
  });

  it("404 se execução inexistente", async () => {
    const fn = (() => Promise.resolve([])) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s });
    await expect(cancelExecution(fn, scope, "g", "missing", undefined, "c"))
      .rejects.toMatchObject({ status: 404, code: "execucao_nao_encontrada" });
  });
});

describe("serialize helpers", () => {
  it("toExecutionResponse preserva sucesso_parcial", () => {
    const view = {
      id: "e1", plan_id: "p", playbook_id: "pb", window_id: null,
      status: "sucesso_parcial" as const, awx_job_id: "j", correlation_id: "c",
      compensates_execution_id: null, requested_by: "r", executed_by: "g",
      precheck_result: null, postcheck_result: null, partial_targets: { a: 1 },
      started_at: null, finished_at: null, timeout_at: new Date(),
      created_at: new Date(), updated_at: new Date(),
    };
    expect(toExecutionResponse(view).status).toBe("sucesso_parcial");
  });

  it("getExecution / listExecutions", async () => {
    const row = { id: "e1", status: "em_execucao" };
    const fn = ((strings: TemplateStringsArray) => {
      const q = strings.join("?");
      if (q.includes("count(*)")) return Promise.resolve([{ total: 1 }]);
      return Promise.resolve([row]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s });
    expect(await getExecution(fn, "e1")).toEqual(row);
    expect(await listExecutions(fn, 1)).toEqual({ items: [row], total: 1 });
  });

  it("applyPostcheck bloqueia promover sucesso_parcial → sucesso", async () => {
    const fn = (() => Promise.resolve([{
      id: "e1", status: "sucesso_parcial",
    }])) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });
    await expect(applyPostcheck(fn, "e1", { ok: true }, "sucesso"))
      .rejects.toMatchObject({ code: "invalid_state_transition" });
  });

  it("applyPostcheck grava status permitido", async () => {
    const updates: unknown[] = [];
    const fn = ((strings: TemplateStringsArray, ...vals: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("update automation_execution")) {
        updates.push(vals);
        return Promise.resolve([]);
      }
      return Promise.resolve([{ id: "e1", status: "em_execucao" }]);
    }) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });
    await applyPostcheck(fn, "e1", { checks: 1 }, "sucesso");
    expect(updates.length).toBe(1);
  });

  it("applyPostcheck não promove rollback_pendente a sucesso", async () => {
    const fn = (() => Promise.resolve([{
      id: "e1", status: "rollback_pendente",
    }])) as unknown as postgres.TransactionSql;
    Object.assign(fn, { unsafe: (s: string) => s, json: (v: unknown) => v });
    await expect(applyPostcheck(fn, "e1", { ok: true }, "sucesso"))
      .rejects.toMatchObject({ code: "invalid_state_transition" });
  });
});
