import { beforeEach, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import type { AutomationPlan, PlanConflict } from "../../lib/automacao/types.js";

vi.mock("../../lib/audit/writer.js", () => ({
  recordAudit: vi.fn(),
}));

import { recordAudit, type AuditEvent } from "../../lib/audit/writer.js";
import {
  approvePlan,
  cancelPlan,
  confirmAwareness,
  createPlan,
  getPlan,
  listPlans,
  previewFromPlan,
  rejectPlan,
  submitPlan,
} from "../../lib/automacao/plans.js";
import { buildPreview, hashPreview } from "../../lib/automacao/pipeline.js";

const scope = { orgId: "org-1", environmentId: "env-1" };
const audit = vi.mocked(recordAudit);

function findAuditEvent(action: string): AuditEvent | undefined {
  return audit.mock.calls.map((call) => call[2]).find((event) => event.action === action);
}

type DeviceRow = {
  id: string;
  name: string;
  management_address: string | null;
  validation_state: string | null;
  archived_at: Date | null;
  platform_id?: string | null;
};

type TxMock = postgres.TransactionSql & {
  unsafe: (value: string) => string;
  json: (value: unknown) => unknown;
};

/** hash-1 é usado em testes que NÃO passam pela verificação B-024 (ex. createPlan, previewFromPlan). */
const basePlan: AutomationPlan & { awareness_confirmed_at: Date | null } = {
  id: "plan-1",
  status: "rascunho",
  intent_text: "verificar uplink",
  plan_structured: {
    target: "router-1",
    action: "Propor: verificar uplink",
    parameters: {},
    impact_summary: "Somente revisão humana",
    estimated_risk: "medium",
  },
  impact_summary: { target: "router-1", execution: "não executado" },
  conflict_count: 0,
  has_blocking_conflicts: false,
  created_by: "requester-1",
  approved_by: null,
  sod_policy: "strict",
  preview_hash: "hash-1",
  awareness_confirmed_at: null,
  expires_at: new Date("2099-01-01T00:00:00.000Z"),
  created_at: new Date("2026-09-01T00:00:00.000Z"),
  updated_at: new Date("2026-09-01T00:00:00.000Z"),
  conflicts: [],
};

/**
 * Plano com o preview_hash real calculado a partir do plan_structured de basePlan.
 * Usado em testes que passam por submitPlan / approvePlan / rejectPlan (B-024).
 */
const realHash = hashPreview(buildPreview(basePlan.plan_structured));
const basePlanRealHash: AutomationPlan & { awareness_confirmed_at: Date | null } = {
  ...basePlan,
  preview_hash: realHash,
};

type TransactionOptions = {
  insertPlan?: AutomationPlan & { awareness_confirmed_at?: Date | null };
  updatePlan?: AutomationPlan & { awareness_confirmed_at?: Date | null };
};

function transactionFor(
  plan: AutomationPlan & { awareness_confirmed_at?: Date | null } = basePlan,
  device: DeviceRow = {
    id: "device-1",
    name: "router-1",
    management_address: "192.0.2.10",
    validation_state: "validated",
    archived_at: null,
  },
  options: TransactionOptions = {},
): { tx: TxMock; calls: string[] } {
  const calls: string[] = [];
  const handler = (strings: TemplateStringsArray): unknown => {
    const query = strings.join(" ");
    calls.push(query);
    if (query.includes("from device")) return [device];
    if (query.includes("from automation_inventory_binding")) return [];
    if (query.includes("insert into automation_plan")) return [options.insertPlan ?? plan];
    if (query.includes("from automation_plan p")) return [plan];
    if (query.includes("select id, device_id")) return plan.conflicts ?? [];
    if (query.includes("update automation_plan")) {
      if (query.includes("set status = 'aprovado'")) {
        return [
          options.updatePlan ?? {
            ...plan,
            status: "aprovado",
            approved_by: "approver-1",
          },
        ];
      }
      return [options.updatePlan ?? plan];
    }
    if (query.includes("from automation_plan")) return [];
    return [];
  };
  const tx = Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
  return { tx, calls };
}

function transactionForList(
  rows: Array<AutomationPlan & { awareness_confirmed_at?: Date | null }>,
  total: number,
): { tx: TxMock } {
  let conflictCallIdx = 0;
  const handler = (strings: TemplateStringsArray): unknown => {
    const query = strings.join(" ");
    if (query.includes("count(*)::int as total")) return [{ total }];
    if (query.includes("from automation_plan p")) return rows;
    if (query.includes("select id, device_id")) {
      const row = rows[conflictCallIdx] ?? rows[0];
      conflictCallIdx += 1;
      return row?.conflicts ?? [];
    }
    return [];
  };
  const tx = Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
  return { tx };
}

function transactionForMissingPlan(): { tx: TxMock } {
  const handler = (strings: TemplateStringsArray): unknown => {
    const query = strings.join(" ");
    if (query.includes("from automation_plan p")) return [];
    if (query.includes("select id, device_id")) return [];
    return [];
  };
  const tx = Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
  return { tx };
}

function transactionForMissingDevice(): { tx: TxMock } {
  const handler = (strings: TemplateStringsArray): unknown => {
    const query = strings.join(" ");
    if (query.includes("from device")) return [];
    return [];
  };
  const tx = Object.assign(handler, {
    unsafe: (value: string) => value,
    json: (value: unknown) => value,
  }) as TxMock;
  return { tx };
}

const warningConflict: PlanConflict = {
  id: "c-1",
  device_id: "device-1",
  severity: "warning",
  description: "sem endereço",
  detected_at: new Date(),
};

describe("operações de planos de automação", () => {
  beforeEach(() => {
    audit.mockReset();
  });

  it("persiste conflitos quando o alvo não tem endereço", async () => {
    const { tx, calls } = transactionFor(undefined, {
      id: "device-1",
      name: "router-1",
      management_address: null,
      validation_state: "validated",
      archived_at: null,
    });

    const created = await createPlan(tx, scope, "requester-1", "verificar uplink", "device-1", "corr-1");

    expect(created.id).toBe("plan-1");
    expect(calls.some((query) => query.includes("insert into automation_plan_conflict"))).toBe(true);
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.plan.conflict_detected" }),
    );
  });

  it("audita conflict_detected com reason canônico no matching RouterOS VLAN", async () => {
    const revisaoPlan = {
      ...basePlan,
      status: "requer_revisao" as const,
      has_blocking_conflicts: true,
      conflict_count: 1,
      plan_structured: {
        ...basePlan.plan_structured,
        parameters: {},
      },
    };
    const { tx } = transactionFor(
      revisaoPlan,
      {
        id: "device-ros",
        name: "lab-ros",
        management_address: "192.0.2.50",
        validation_state: "validated",
        archived_at: null,
        platform_id: "routeros",
      },
      { insertPlan: revisaoPlan },
    );

    const created = await createPlan(
      tx,
      scope,
      "requester-1",
      "Criar vlan 100 na bridge br-lab tagged ether2 nome lab",
      "device-ros",
      "corr-ros-vlan",
    );

    expect(created.status).toBe("requer_revisao");
    expect(created.conflicts.some((c) => c.codigo === "routeros_vlan_id_invalido")).toBe(true);
    const conflictEvent = findAuditEvent("automation.plan.conflict_detected");
    expect(conflictEvent).toMatchObject({
      action: "automation.plan.conflict_detected",
      params: { reason: "routeros_vlan_id_invalido" },
    });
  });

  it("retorna plano por id e null quando inexistente", async () => {
    const { tx } = transactionFor(basePlan);
    await expect(getPlan(tx, "plan-1")).resolves.toMatchObject({ id: "plan-1" });

    const { tx: missingTx } = transactionForMissingPlan();
    await expect(getPlan(missingTx, "plan-missing")).resolves.toBeNull();
  });

  it("lista planos com e sem filtro de status", async () => {
    const pendingPlan = { ...basePlan, id: "plan-2", status: "aguardando_aprovacao" as const };
    const { tx: allTx } = transactionForList([basePlan, pendingPlan], 2);
    const all = await listPlans(allTx, null, 1);
    expect(all.items).toHaveLength(2);
    expect(all.total).toBe(2);

    const { tx: filteredTx } = transactionForList([pendingPlan], 1);
    const filtered = await listPlans(filteredTx, "aguardando_aprovacao", 1);
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]?.status).toBe("aguardando_aprovacao");
    expect(filtered.total).toBe(1);
  });

  it("falha quando insert do plano não retorna linha", async () => {
    const calls: string[] = [];
    const handler = (strings: TemplateStringsArray): unknown => {
      const query = strings.join(" ");
      calls.push(query);
      if (query.includes("from device")) {
        return [{
          id: "device-1",
          name: "router-1",
          management_address: "192.0.2.10",
          validation_state: "validated",
          archived_at: null,
        }];
      }
      if (query.includes("insert into automation_plan")) return [];
      return [];
    };
    const tx = Object.assign(handler, {
      unsafe: (value: string) => value,
      json: (value: unknown) => value,
    }) as TxMock;

    await expect(
      createPlan(tx, scope, "requester-1", "verificar uplink", "device-1", "corr-no-insert"),
    ).rejects.toThrow("plano não persistido");
  });

  it("retorna 404 ao criar plano para dispositivo inexistente", async () => {
    const { tx } = transactionForMissingDevice();
    await expect(
      createPlan(tx, scope, "requester-1", "verificar uplink", "device-missing", "corr-404"),
    ).rejects.toMatchObject({ code: "dispositivo_nao_encontrado" });
  });

  it("nega submissão com warning sem ciência explícita", async () => {
    const warningPlan = { ...basePlanRealHash, conflict_count: 1, conflicts: [warningConflict] };
    const { tx } = transactionFor(warningPlan);

    await expect(submitPlan(tx, scope, "requester-1", "plan-1", "corr-2")).rejects.toMatchObject({
      code: "invalid_state_transition",
    });
  });

  it("nega confirmAwareness em caminhos inválidos", async () => {
    const warningPlan = { ...basePlan, conflict_count: 1, conflicts: [warningConflict] };
    const { tx: denyActorTx } = transactionFor(warningPlan);
    await expect(
      confirmAwareness(denyActorTx, scope, "other-user", "plan-1", "corr-deny-actor"),
    ).rejects.toMatchObject({ code: "acesso_negado" });

    const { tx: noWarningTx } = transactionFor(basePlan);
    await expect(
      confirmAwareness(noWarningTx, scope, "requester-1", "plan-1", "corr-no-warning"),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });

    const errorConflict: PlanConflict = {
      id: "c-2",
      device_id: "device-1",
      severity: "error",
      description: "bloqueio",
      detected_at: new Date(),
    };
    const errorPlan = { ...basePlan, conflicts: [errorConflict] };
    const { tx: errorTx } = transactionFor(errorPlan);
    await expect(
      confirmAwareness(errorTx, scope, "requester-1", "plan-1", "corr-error"),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });

    const pendingWarningPlan = {
      ...basePlan,
      status: "aguardando_aprovacao" as const,
      conflict_count: 1,
      conflicts: [warningConflict],
    };
    const { tx: pendingTx } = transactionFor(pendingWarningPlan);
    await expect(
      confirmAwareness(pendingTx, scope, "requester-1", "plan-1", "corr-pending"),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
  });

  it("confirma ciência e submete com expiração de 48 horas", async () => {
    const warningPlan = { ...basePlanRealHash, conflict_count: 1, conflicts: [warningConflict] };
    const { tx } = transactionFor(warningPlan);

    await confirmAwareness(tx, scope, "requester-1", "plan-1", "corr-3");
    const submittedPlan = {
      ...warningPlan,
      awareness_confirmed_at: new Date("2026-09-01T00:00:00.000Z"),
    };
    const { tx: submitTx } = transactionFor(submittedPlan);
    await submitPlan(submitTx, scope, "requester-1", "plan-1", "corr-4");

    const submittedEvent = findAuditEvent("automation.plan.submitted");
    expect(submittedEvent).toMatchObject({
      action: "automation.plan.submitted",
      params: { expires_at: "now+48h" },
    });
  });

  it("nega autoaprovação e registra o evento de segurança", async () => {
    const { tx } = transactionFor({ ...basePlanRealHash, status: "aguardando_aprovacao" });

    const result = await approvePlan(tx, scope, "requester-1", "plan-1", "não aplicável", "corr-5");

    expect(result).toEqual({ denied: true });
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({
        action: "automation.plan.auto_approve_denied",
        outcome: "negado",
      }),
    );
  });

  it("propaga falha de auditoria e não devolve operação como commitada", async () => {
    audit.mockRejectedValueOnce(new Error("audit indisponível"));
    const { tx } = transactionFor({ ...basePlanRealHash, status: "aguardando_aprovacao" });

    await expect(approvePlan(tx, scope, "approver-1", "plan-1", "revisado", "corr-6")).rejects.toThrow(
      "audit indisponível",
    );
  });

  it("cria plano em requer_revisao quando intenção menciona password", async () => {
    const revisaoPlan = {
      ...basePlan,
      status: "requer_revisao" as const,
      has_blocking_conflicts: true,
      conflict_count: 1,
    };
    const { tx } = transactionFor(revisaoPlan, {
      id: "device-1",
      name: "router-1",
      management_address: "192.0.2.10",
      validation_state: "validated",
      archived_at: null,
    }, { insertPlan: revisaoPlan });

    const created = await createPlan(
      tx,
      scope,
      "requester-1",
      "trocar password do uplink",
      "device-1",
      "corr-pw",
    );

    expect(created.status).toBe("requer_revisao");
    expect(created.has_blocking_conflicts).toBe(true);
    expect(created.conflicts.some((c) => c.severity === "error")).toBe(true);
    const createdEvent = findAuditEvent("automation.plan.created");
    expect(createdEvent).toMatchObject({
      action: "automation.plan.created",
      params: { status: "requer_revisao" },
    });
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.plan.requires_review" }),
    );
  });

  it("rejeita submissão com conflito impeditivo pendente", async () => {
    const blockingPlan = {
      ...basePlanRealHash,
      has_blocking_conflicts: true,
      status: "rascunho" as const,
    };
    const { tx } = transactionFor(blockingPlan);

    await expect(submitPlan(tx, scope, "requester-1", "plan-1", "corr-block")).rejects.toMatchObject({
      code: "conflito_imperativo_pendente",
    });
  });

  it("reprova plano aguardando aprovação", async () => {
    const pendingPlan = { ...basePlanRealHash, status: "aguardando_aprovacao" as const };
    const { tx } = transactionFor(pendingPlan, undefined, {
      updatePlan: { ...pendingPlan, status: "reprovado" },
    });

    const result = await rejectPlan(tx, scope, "approver-1", "plan-1", "escopo inadequado", "corr-reject");

    expect(result).toMatchObject({ denied: false });
    const rejectedEvent = findAuditEvent("automation.plan.rejected");
    expect(rejectedEvent).toMatchObject({
      action: "automation.plan.rejected",
      params: { justificativa: "escopo inadequado" },
    });
  });

  it("permite gestor cancelar plano de outro usuário sem restrição", async () => {
    const otherPlan = { ...basePlan, created_by: "requester-1", status: "aguardando_aprovacao" as const };
    const { tx } = transactionFor(otherPlan, undefined, {
      updatePlan: { ...otherPlan, status: "cancelado" },
    });

    await cancelPlan(tx, scope, "gestor-1", "plan-1", "prioridade alterada", "corr-gestor", "gestor");

    const cancelled = findAuditEvent("automation.plan.cancelled");
    expect(cancelled).toMatchObject({
      action: "automation.plan.cancelled",
      params: { reason: "prioridade alterada" },
    });
  });

  it("permite engenheiro cancelar apenas plano próprio", async () => {
    const ownPlan = { ...basePlan, status: "rascunho" as const };
    const { tx: ownTx } = transactionFor(ownPlan, undefined, {
      updatePlan: { ...ownPlan, status: "cancelado" },
    });

    await cancelPlan(ownTx, scope, "requester-1", "plan-1", "desistência", "corr-cancel-own", "engenheiro");

    expect(audit).toHaveBeenCalledWith(
      ownTx,
      scope,
      expect.objectContaining({ action: "automation.plan.cancelled" }),
    );

    const otherPlan = { ...basePlan, created_by: "requester-1", status: "rascunho" as const };
    const { tx: otherTx } = transactionFor(otherPlan);

    await expect(
      cancelPlan(otherTx, scope, "engenheiro-2", "plan-1", "tentativa", "corr-cancel-deny", "engenheiro"),
    ).rejects.toMatchObject({ code: "acesso_negado" });
  });

  it("nega aprovação de plano inexistente ou com conflito impeditivo", async () => {
    const { tx: missingTx } = transactionForMissingPlan();
    await expect(
      approvePlan(missingTx, scope, "approver-1", "plan-missing", "n/a", "corr-missing"),
    ).rejects.toMatchObject({ code: "plano_nao_encontrado" });

    const blockingPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      has_blocking_conflicts: true,
      created_by: "requester-1",
    };
    const { tx: blockingTx } = transactionFor(blockingPlan);
    await expect(
      approvePlan(blockingTx, scope, "approver-1", "plan-1", "ignorar bloqueio", "corr-blocking"),
    ).rejects.toMatchObject({ code: "conflito_imperativo_pendente" });
  });

  it("nega aprovação de plano expirado", async () => {
    const expiredPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      expires_at: new Date("2020-01-01T00:00:00.000Z"),
    };
    const { tx } = transactionFor(expiredPlan);

    await expect(
      approvePlan(tx, scope, "approver-1", "plan-1", "tarde demais", "corr-expired"),
    ).rejects.toMatchObject({ code: "plano_expirado" });
  });

  it("nega reprovação de plano expirado (paridade contrato)", async () => {
    const expiredPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      expires_at: new Date("2020-01-01T00:00:00.000Z"),
    };
    const { tx } = transactionFor(expiredPlan);

    await expect(
      rejectPlan(tx, scope, "approver-1", "plan-1", "tarde demais", "corr-reject-expired"),
    ).rejects.toMatchObject({ code: "plano_expirado" });
  });

  it("aprova plano com aprovador diferente do solicitante", async () => {
    const pendingPlan = { ...basePlanRealHash, status: "aguardando_aprovacao" as const };
    const approvedPlan = {
      ...pendingPlan,
      status: "aprovado" as const,
      approved_by: "approver-1",
    };
    const { tx } = transactionFor(pendingPlan, undefined, { updatePlan: approvedPlan });

    const result = await approvePlan(tx, scope, "approver-1", "plan-1", "aprovado após revisão", "corr-approve");

    expect(result).toMatchObject({
      denied: false,
      plan: { status: "aprovado", approved_by: "approver-1" },
    });
    const approvedEvent = findAuditEvent("automation.plan.approved");
    expect(approvedEvent).toMatchObject({
      action: "automation.plan.approved",
      params: { approved_by: "approver-1", justificativa: "aprovado após revisão" },
    });
  });

  it("nega submissão para ator não dono do plano", async () => {
    const { tx } = transactionFor(basePlanRealHash);
    await expect(submitPlan(tx, scope, "other-user", "plan-1", "corr-deny-submit")).rejects.toMatchObject({
      code: "acesso_negado",
    });
  });

  it("nega transição inválida quando update não retorna linha", async () => {
    const pendingPlan = { ...basePlanRealHash, status: "aguardando_aprovacao" as const };
    const calls: string[] = [];
    const handler = (strings: TemplateStringsArray): unknown => {
      const query = strings.join(" ");
      calls.push(query);
      if (query.includes("from automation_plan p")) return [pendingPlan];
      if (query.includes("select id, device_id")) return [];
      if (query.includes("update automation_plan")) return [];
      return [];
    };
    const tx = Object.assign(handler, {
      unsafe: (value: string) => value,
      json: (value: unknown) => value,
    }) as TxMock;

    await expect(
      approvePlan(tx, scope, "approver-1", "plan-1", "sem linha", "corr-no-update"),
    ).rejects.toMatchObject({ code: "invalid_state_transition" });
  });

  it("cancela plano com reason indefinido", async () => {
    const ownPlan = { ...basePlan, status: "requer_revisao" as const };
    const { tx } = transactionFor(ownPlan, undefined, {
      updatePlan: { ...ownPlan, status: "cancelado" },
    });

    await cancelPlan(tx, scope, "gestor-1", "plan-1", undefined, "corr-no-reason");

    const cancelled = findAuditEvent("automation.plan.cancelled");
    expect(cancelled).toMatchObject({
      action: "automation.plan.cancelled",
      params: { reason: null },
    });
  });

  it("lista planos com total zero quando count vem vazio", async () => {
    const handler = (strings: TemplateStringsArray): unknown => {
      const query = strings.join(" ");
      if (query.includes("count(*)::int as total")) return [];
      if (query.includes("from automation_plan p")) return [];
      return [];
    };
    const tx = Object.assign(handler, {
      unsafe: (value: string) => value,
      json: (value: unknown) => value,
    }) as TxMock;

    const result = await listPlans(tx, null, 1);
    expect(result).toEqual({ items: [], total: 0 });
  });

  it("gera preview somente com dados estruturados e imutáveis", () => {
    const preview = previewFromPlan({
      ...basePlan,
      plan_structured: {
        ...basePlan.plan_structured,
        parameters: { interface: "uplink" },
      },
      conflicts: [],
    });

    expect(preview).toEqual(
      expect.objectContaining({
        plan_id: "plan-1",
        preview_hash: "hash-1",
        diff_lines: [
          { op: "context", description: "Alvo operacional: router-1" },
          { op: "add", description: "Propor: verificar uplink" },
          {
            op: "context",
            description: "Impacto estimado: Somente revisão humana",
          },
        ],
      }),
    );
    expect(JSON.stringify(preview)).not.toMatch(/password|secret|token|credential|private[_ -]?key/i);
  });

  // ── B-023: simetria 4-olhos na reprovação ─────────────────────────────────

  it("B-023: solicitante não pode reprovar o próprio plano — evento auditado", async () => {
    const pendingPlan = { ...basePlanRealHash, status: "aguardando_aprovacao" as const };
    const { tx } = transactionFor(pendingPlan);

    const result = await rejectPlan(tx, scope, "requester-1", "plan-1", "auto-reprova", "corr-b023-deny");

    expect(result).toEqual({ denied: true });
    expect(audit).toHaveBeenCalledTimes(1);
    const event = audit.mock.calls[0]![2];
    expect(event.action).toBe("automation.plan.auto_approve_denied");
    expect(event.outcome).toBe("negado");
    expect(event.params).toMatchObject({ reason: "solicitante_e_reprovador" });
  });

  it("B-023: outro gestor pode reprovar plano que não criou", async () => {
    const pendingPlan = { ...basePlanRealHash, status: "aguardando_aprovacao" as const, created_by: "requester-1" };
    const { tx } = transactionFor(pendingPlan, undefined, {
      updatePlan: { ...pendingPlan, status: "reprovado" },
    });

    const result = await rejectPlan(tx, scope, "gestor-outro", "plan-1", "fora do escopo", "corr-b023-ok");

    expect(result).toMatchObject({ denied: false, plan: { status: "reprovado" } });
    expect(audit).toHaveBeenCalledWith(
      tx,
      scope,
      expect.objectContaining({ action: "automation.plan.rejected" }),
    );
  });

  it("B-023: rejectPlan retorna 404 para plano inexistente", async () => {
    const { tx } = transactionForMissingPlan();
    await expect(
      rejectPlan(tx, scope, "gestor-1", "plan-missing", "justificativa", "corr-b023-missing"),
    ).rejects.toMatchObject({ code: "plano_nao_encontrado" });
  });

  // ── B-024: verificação runtime de preview_hash ─────────────────────────────

  it("B-024: submit aceita plano com hash coerente", async () => {
    const validPlan = { ...basePlanRealHash, status: "rascunho" as const };
    const { tx } = transactionFor(validPlan);
    // Não lança — hash real corresponde ao buildPreview do plan_structured
    await expect(submitPlan(tx, scope, "requester-1", "plan-1", "corr-b024-ok")).resolves.toBeDefined();
  });

  it("B-024: submit recusa plano com hash adulterado", async () => {
    const tamperedPlan = { ...basePlanRealHash, status: "rascunho" as const, preview_hash: "hash-adulterado" };
    const { tx } = transactionFor(tamperedPlan);

    await expect(submitPlan(tx, scope, "requester-1", "plan-1", "corr-b024-tampered")).rejects.toMatchObject({
      code: "preview_hash_divergente",
    });
  });

  it("B-024: approve recusa plano com hash adulterado", async () => {
    const tamperedPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      created_by: "requester-1",
      preview_hash: "hash-adulterado",
    };
    const { tx } = transactionFor(tamperedPlan);

    await expect(
      approvePlan(tx, scope, "approver-1", "plan-1", "aprovando", "corr-b024-approve-tampered"),
    ).rejects.toMatchObject({ code: "preview_hash_divergente" });
  });

  it("B-024: reject recusa plano com hash adulterado", async () => {
    const tamperedPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      created_by: "requester-1",
      preview_hash: "hash-adulterado",
    };
    const { tx } = transactionFor(tamperedPlan);

    await expect(
      rejectPlan(tx, scope, "approver-1", "plan-1", "reprovando", "corr-b024-reject-tampered"),
    ).rejects.toMatchObject({ code: "preview_hash_divergente" });
  });

  it("B-024: approve aceita plano com hash coerente", async () => {
    const validPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      created_by: "requester-1",
    };
    const approvedPlan = { ...validPlan, status: "aprovado" as const, approved_by: "approver-1" };
    const { tx } = transactionFor(validPlan, undefined, { updatePlan: approvedPlan });

    const result = await approvePlan(tx, scope, "approver-1", "plan-1", "verificado", "corr-b024-approve-ok");
    expect(result).toMatchObject({ denied: false, plan: { status: "aprovado" } });
  });

  it("preview HTTP usa o mesmo canônico de buildPreview do hash na criação", async () => {
    const { buildPreview, hashPreview } = await import("../../lib/automacao/pipeline.js");
    const structured = {
      target: "router-1",
      action: "Propor: validar uplink",
      parameters: {},
      impact_summary: "Alteração proposta somente para revisão humana; nenhuma escrita será executada.",
      estimated_risk: "medium" as const,
    };
    const lines = buildPreview(structured);
    const preview = previewFromPlan({
      ...basePlan,
      plan_structured: structured,
      preview_hash: hashPreview(lines),
      conflicts: [],
    });
    expect(preview.diff_lines).toEqual(lines);
    expect(preview.preview_hash).toBe(hashPreview(preview.diff_lines));
  });

  it("ADR-0039: lab_rbac permite autoaprovação do solicitante", async () => {
    const pendingPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      sod_policy: "lab_rbac" as const,
    };
    const { tx } = transactionFor(pendingPlan, undefined, {
      updatePlan: {
        ...pendingPlan,
        status: "aprovado",
        approved_by: "requester-1",
      },
    });
    const result = await approvePlan(tx, scope, "requester-1", "plan-1", "lab ok", "corr-lab-approve");
    expect(result).toMatchObject({ denied: false, plan: { status: "aprovado" } });
    expect(findAuditEvent("automation.plan.auto_approve_denied")).toBeUndefined();
  });

  it("ADR-0039: lab_rbac permite autoreprovação do solicitante", async () => {
    const pendingPlan = {
      ...basePlanRealHash,
      status: "aguardando_aprovacao" as const,
      sod_policy: "lab_rbac" as const,
    };
    const { tx } = transactionFor(pendingPlan, undefined, {
      updatePlan: { ...pendingPlan, status: "reprovado" },
    });
    const result = await rejectPlan(tx, scope, "requester-1", "plan-1", "lab reject", "corr-lab-reject");
    expect(result).toMatchObject({ denied: false });
  });

  it("ADR-0039: create persiste sod_policy=strict por default (sem binding lab_routeros_vlan)", async () => {
    const { tx, calls } = transactionFor(
      { ...basePlan, sod_policy: "strict" },
      {
        id: "device-1",
        name: "router-1",
        management_address: "192.0.2.10",
        validation_state: "validated",
        archived_at: null,
        platform_id: "cisco_ios_xe",
      },
      { insertPlan: { ...basePlan, sod_policy: "strict" } },
    );
    await createPlan(tx, scope, "requester-1", "verificar uplink do core", "device-1", "corr-sod-strict");
    expect(calls.some((c) => c.includes("from automation_inventory_binding") || c.includes("insert into automation_plan"))).toBe(true);
    const created = findAuditEvent("automation.plan.created");
    expect(created?.params).toMatchObject({ sod_policy: "strict" });
  });
});
