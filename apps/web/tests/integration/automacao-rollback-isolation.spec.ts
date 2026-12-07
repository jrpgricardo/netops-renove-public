import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { dispararRollback } from "../../lib/automacao/rollback.js";
import { listVendorLimits, setVendorLimits, checkVendorWriteAllowed } from "../../lib/automacao/vendor-limits.js";
import { timeoutAllPendingExecutions } from "../../lib/automacao/timeout.js";

/**
 * T971 · Integração W8-CorteB:
 * - Rollback humano e automático com compensação vinculada e auditoria (T960)
 * - Limites de escrita por fornecedor com deny-by-default e RLS (T961)
 * - Timeout de execuções de 30min e auditoria fail-closed (T962)
 */

describe("W8-CorteB — Rollback, Limites de Escrita e Timeout", () => {
  let h: Harness;
  let orgA: string, envA: string, userReq: string, userExec: string;
  let orgB: string, envB: string;
  let planA: string, playbookRollbackA: string, playbookSemRollbackA: string;
  let deviceA: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('orga-w8', 'orga-w8') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oA!.id}, 'prod', 'prod') returning id`;
    orgA = oA!.id; envA = eA!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('orgb-w8', 'orgb-w8') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${oB!.id}, 'prod', 'prod') returning id`;
    orgB = oB!.id; envB = eB!.id;

    const [uReq] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('req-w8@test', 'h') returning id`;
    const [uExec] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('exec-w8@test', 'h') returning id`;
    userReq = uReq!.id; userExec = uExec!.id;

    // Dispositivo para pré-check / limites
    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (org_id, environment_id, name, management_address, vendor_id, platform_id, validation_state)
      values (${orgA}, ${envA}, 'rtr-cisco-01', '10.0.0.1', 'cisco', 'ios-xe', 'validated')
      returning id`;
    deviceA = dev!.id;

    const [plan] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash, approved_by)
      values (
        ${orgA}, ${envA}, ${userReq}, 'pos_checagem_falhou', 'intenção w8 rollback',
        ${h.admin.json({ target: deviceA, action: "VLAN" })}, ${h.admin.json({ target: deviceA })},
        0, false, 'hash-w8', ${userExec}
      ) returning id`;
    planA = plan!.id;

    // Compensação catalogada (T1225) — playbook dedicado, distinto da ida.
    const [pbComp] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, risk, awx_job_template_id, active, version, created_by,
        rollback_declared, rollback_mode, homologation_status, lab_only, content_hash
      ) values (
        ${orgA}, ${envA}, 'vlan-w8-rb-comp', 'VLAN W8 RB compensação', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'baixo', 'tmpl-w8-rb', true, 1, ${userExec},
        true, 'humano', 'homologado', true, ${"c".repeat(64)}
      ) returning id`;

    // Playbook de ida com rollback_playbook_id → compensação
    const [pbR] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, risk, awx_job_template_id, active, version, created_by,
        rollback_declared, rollback_mode, rollback_playbook_id,
        homologation_status, lab_only, content_hash
      ) values (
        ${orgA}, ${envA}, 'vlan-w8-rb', 'VLAN W8 RB', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'baixo', 'tmpl-w8', true, 1, ${userExec},
        true, 'humano', ${pbComp!.id},
        'homologado', true, ${"d".repeat(64)}
      ) returning id`;
    playbookRollbackA = pbR!.id;

    // Playbook SEM rollback declarado
    const [pbNo] = await h.admin<{ id: string }[]>`
      insert into automation_playbook (
        org_id, environment_id, slug, name, playbook_type, command_class,
        platforms, risk, awx_job_template_id, active, version, created_by,
        rollback_declared, rollback_mode
      ) values (
        ${orgA}, ${envA}, 'vlan-w8-no-rb', 'VLAN W8 No RB', 'vlan', 'vlan',
        ARRAY['cisco_ios_xe']::text[], 'baixo', 'tmpl-w8-no', true, 1, ${userExec},
        false, 'humano'
      ) returning id`;
    playbookSemRollbackA = pbNo!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 600_000);

  // -------------------------------------------------------------------------
  // T961: Limites de escrita por fornecedor (deny-by-default + RLS)
  // -------------------------------------------------------------------------
  it("T961: deny-by-default rejeita escrita quando não há linha configurada", async () => {
    const permitido = await comEscopo(orgA, envA, (tx) =>
      checkVendorWriteAllowed(tx, { orgId: orgA, environmentId: envA }, "cisco_ios_xe", "vlan"),
    );
    expect(permitido).toBe(false);
  });

  it("T961: admin configura limite permitido para par piloto e lista com RLS", async () => {
    await comEscopo(orgA, envA, (tx) =>
      setVendorLimits(
        tx,
        { orgId: orgA, environmentId: envA },
        userExec,
        [{ vendor: "cisco_ios_xe", command_class: "vlan", allowed: true }],
        "corr-limite-set",
      ),
    );

    const permitido = await comEscopo(orgA, envA, (tx) =>
      checkVendorWriteAllowed(tx, { orgId: orgA, environmentId: envA }, "ios-xe", "vlan"),
    );
    expect(permitido).toBe(true);

    // Tenant B não enxerga o limite configurado de Tenant A (RLS)
    const limitesB = await comEscopo(orgB, envB, (tx) =>
      listVendorLimits(tx),
    );
    expect(limitesB.items).toHaveLength(0);
  });

  it("T961: tentativa de cadastrar par fora do piloto é rejeitada com DomainError", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        setVendorLimits(
          tx,
          { orgId: orgA, environmentId: envA },
          userExec,
          [{ vendor: "arista_eos", command_class: "bgp", allowed: true }],
          "corr-limite-invalido",
        ),
      ),
    ).rejects.toThrow();
  });

  // -------------------------------------------------------------------------
  // T960: Rollback governado (humano e automático)
  // -------------------------------------------------------------------------
  it("T960: rollback rejeitado com 409 rollback_indisponivel se playbook não declara rollback", async () => {
    // Cria execução com falha de pós-checagem vinculada ao playbook sem rollback
    const [exec] = await h.admin<{ id: string }[]>`
      insert into automation_execution (
        org_id, environment_id, plan_id, playbook_id, status,
        requested_by, executed_by, correlation_id
      ) values (
        ${orgA}, ${envA}, ${planA}, ${playbookSemRollbackA}, 'pos_checagem_falhou',
        ${userReq}, ${userExec}, 'corr-exec-sem-rb'
      ) returning id`;

    await expect(
      comEscopo(orgA, envA, (tx) =>
        dispararRollback(
          tx,
          { orgId: orgA, environmentId: envA },
          { userId: userExec, principal: { role: "gestor", unitRestriction: [] } },
          exec!.id,
          "corr-rb-indisp",
        ),
      ),
    ).rejects.toMatchObject({ status: 409, code: "rollback_indisponivel" });
  });

  it("T960: rollback humano sem janela ativa rejeita com 409 fora_da_janela", async () => {
    const [exec] = await h.admin<{ id: string }[]>`
      insert into automation_execution (
        org_id, environment_id, plan_id, playbook_id, status,
        requested_by, executed_by, correlation_id
      ) values (
        ${orgA}, ${envA}, ${planA}, ${playbookRollbackA}, 'pos_checagem_falhou',
        ${userReq}, ${userExec}, 'corr-exec-rb-janela'
      ) returning id`;

    await expect(
      comEscopo(orgA, envA, (tx) =>
        dispararRollback(
          tx,
          { orgId: orgA, environmentId: envA },
          { userId: userExec, principal: { role: "gestor", unitRestriction: [] } },
          exec!.id,
          "corr-rb-sem-janela",
        ),
      ),
    ).rejects.toMatchObject({ status: 409, code: "fora_da_janela" });
  });

  // -------------------------------------------------------------------------
  // T962: Timeout de execuções de 30 minutos e auditoria
  // -------------------------------------------------------------------------
  it("T962: timeout_automation_executions_due transiciona execuções expiradas para falhou", async () => {
    const [planExp] = await h.admin<{ id: string }[]>`
      insert into automation_plan
        (org_id, environment_id, created_by, status, intent_text, plan_structured,
         impact_summary, conflict_count, has_blocking_conflicts, preview_hash, approved_by)
      values (
        ${orgA}, ${envA}, ${userReq}, 'em_execucao', 'intenção expirada',
        ${h.admin.json({ target: deviceA })}, ${h.admin.json({ target: deviceA })},
        0, false, 'hash-exp', ${userExec}
      ) returning id`;

    const [execExp] = await h.admin<{ id: string }[]>`
      insert into automation_execution (
        org_id, environment_id, plan_id, playbook_id, status,
        requested_by, executed_by, correlation_id, timeout_at
      ) values (
        ${orgA}, ${envA}, ${planExp!.id}, ${playbookRollbackA}, 'em_execucao',
        ${userReq}, ${userExec}, 'corr-exec-timeout', now() - interval '5 minutes'
      ) returning id`;

    // Executa varredura de timeout
    const afetados = await comEscopo(orgA, envA, (tx) =>
      timeoutAllPendingExecutions(tx, "corr-timeout-sweep"),
    );

    expect(afetados).toBeGreaterThanOrEqual(1);

    // Confirma status terminal no banco
    const [execDb] = await h.admin<{ status: string }[]>`
      select status from automation_execution where id = ${execExp!.id}`;
    expect(execDb?.status).toBe("falhou");

    const [planDb] = await h.admin<{ status: string }[]>`
      select status from automation_plan where id = ${planExp!.id}`;
    expect(planDb?.status).toBe("falhou");
  });
});
