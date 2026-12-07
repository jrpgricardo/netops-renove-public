import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * Fase C · auditoria migrations 0050–0054 (catálogo CML / F2 sessões / Forti AO).
 * Idempotência das fatias ON CONFLICT / DROP IF EXISTS + integridade RLS/grants.
 */
const MIGRATIONS = join(import.meta.dirname, "../../../../db/migrations");

const LAB_CLASSES = [
  "simulador_iosxe_vlan",
  "simulador_fortios_policy",
  "lab_routeros_vlan",
  "lab_cml_iosxe_vlan",
  "lab_fortios_address_object",
] as const;

describe("migrations 0050–0054 — catálogo / sessões F2", () => {
  let h: Harness;
  let orgId: string;
  let envId: string;
  let userId: string;
  let deviceId: string;

  beforeAll(async () => {
    h = await startHarness();
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('mig-c1', 'mig-c1') returning id`;
    orgId = org!.id;
    const [env] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${orgId}, 'lab', 'lab') returning id`;
    envId = env!.id;
    const [user] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('mig-c1@t', 'h') returning id`;
    userId = user!.id;
    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address,
        vendor_id, platform_id, validation_state
      ) values (
        ${orgId}, ${envId}, 'dev-c1', '203.0.113.10',
        'cisco', 'cml', 'validated'
      ) returning id`;
    deviceId = dev!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("0050: platform cml presente e distinta de ios-xe", async () => {
    const [cml] = await h.admin<
      {
        id: string;
        vendor_id: string;
        device_type: string;
        discovery_profile: string;
        default_port: number;
      }[]
    >`select id, vendor_id, device_type, discovery_profile, default_port
      from platform where id = 'cml'`;
    expect(cml).toMatchObject({
      id: "cml",
      vendor_id: "cisco",
      device_type: "controller",
      discovery_profile: "cml",
      default_port: 443,
    });
    const iosxe = await h.admin<{ id: string }[]>`
      select id from platform where id = 'ios-xe' or id = 'cisco_ios_xe'`;
    expect(iosxe.some((r) => r.id === "cml")).toBe(false);
  });

  it("0050: reaplicar INSERT é idempotente (ON CONFLICT)", async () => {
    const sql = readFileSync(join(MIGRATIONS, "0050_catalogo_platform_cml.sql"), "utf8");
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
    const rows = await h.admin`select id from platform where id = 'cml'`;
    expect(rows).toHaveLength(1);
  });

  it("0051/0053: lab_class CHECK cobre as cinco classes do piloto", async () => {
    const [ck] = await h.admin<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def
      from pg_constraint
      where conname = 'ck_automation_inventory_binding_lab_class'`;
    expect(ck?.def).toBeTruthy();
    for (const lc of LAB_CLASSES) {
      expect(ck!.def).toContain(lc);
    }
  });

  it("0051/0053: reaplicar CHECK lab_class (DROP IF EXISTS) é idempotente e não regride", async () => {
    await expect(
      h.owner.unsafe(readFileSync(join(MIGRATIONS, "0051_lab_cml_iosxe_vlan.sql"), "utf8")),
    ).resolves.toBeDefined();
    const [ckAfter51] = await h.owner<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def
      from pg_constraint
      where conname = 'ck_automation_inventory_binding_lab_class'`;
    // Reaplicar 0051 não pode remover lab_fortios_address_object (conjunto final do piloto).
    expect(ckAfter51?.def).toContain("lab_fortios_address_object");
    expect(ckAfter51?.def).toContain("lab_cml_iosxe_vlan");

    await expect(
      h.owner.unsafe(
        readFileSync(join(MIGRATIONS, "0053_automation_f2_fortios_write_session.sql"), "utf8"),
      ),
    ).resolves.toBeDefined();
    await expect(
      h.owner.unsafe(
        readFileSync(join(MIGRATIONS, "0053_automation_f2_fortios_write_session.sql"), "utf8"),
      ),
    ).resolves.toBeDefined();
  });

  it("0052: reaplicar arquivo completo é idempotente", async () => {
    const sql = readFileSync(
      join(MIGRATIONS, "0052_automation_f2_cml_iosxe_write_session.sql"),
      "utf8",
    );
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
  });

  it("binding aceita lab_cml_iosxe_vlan e lab_fortios_address_object", async () => {
    await h.admin`
      insert into automation_inventory_binding
        (org_id, environment_id, device_id, lab_class, inventory_name, active, created_by)
      values
        (${orgId}, ${envId}, ${deviceId}, 'lab_cml_iosxe_vlan', 'lab-cml-iosxe', true, ${userId}),
        (${orgId}, ${envId}, ${deviceId}, 'lab_fortios_address_object', 'lab-fortios-hw', true, ${userId})
      on conflict do nothing`;
    const rows = await h.admin<{ lab_class: string }[]>`
      select lab_class from automation_inventory_binding
      where org_id = ${orgId} and device_id = ${deviceId}
      order by lab_class`;
    expect(rows.map((r) => r.lab_class)).toEqual(
      expect.arrayContaining(["lab_cml_iosxe_vlan", "lab_fortios_address_object"]),
    );
  });

  it("0052/0053: tabelas F2 com RLS FORCE + grants netops_app (sem DELETE)", async () => {
    for (const table of [
      "automation_f2_cml_iosxe_write_session",
      "automation_f2_fortios_write_session",
    ] as const) {
      const [rls] = await h.admin<{ rls: boolean; force: boolean }[]>`
        select c.relrowsecurity as rls, c.relforcerowsecurity as force
        from pg_class c where c.relname = ${table}`;
      expect(rls, table).toEqual({ rls: true, force: true });

      const pols = await h.admin<{ polname: string }[]>`
        select polname from pg_policy where polrelid = ${table}::regclass`;
      expect(pols.map((p) => p.polname)).toContain(`${table}_scope`);

      const grants = await h.admin<{ privilege_type: string }[]>`
        select privilege_type
        from information_schema.role_table_grants
        where table_name = ${table} and grantee = 'netops_app'
        order by privilege_type`;
      const privs = grants.map((g) => g.privilege_type);
      expect(privs).toEqual(expect.arrayContaining(["SELECT", "INSERT", "UPDATE"]));
      expect(privs).not.toContain("DELETE");
    }
  });

  it("0052/0053: sessão F2 isolada por RLS (A não vê B)", async () => {
    const [orgB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('mig-c1-b', 'mig-c1-b') returning id`;
    const [envB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${orgB!.id}, 'lab', 'lab') returning id`;

    const [sessA] = await h.admin<{ id: string }[]>`
      insert into automation_f2_fortios_write_session
        (org_id, environment_id, starts_at, ends_at, authorized_by, justification, device_id)
      values (
        ${orgId}, ${envId}, now(), now() + interval '1 hour',
        ${userId}, 'auditoria c1 lab', ${deviceId}
      ) returning id`;

    const comEscopo =
      (org: string, env: string) =>
      <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
        h.app.begin(async (tx) => {
          await tx`select set_config('app.current_org', ${org}, true),
                          set_config('app.current_env', ${env}, true)`;
          return fn(tx);
        });

    const vistoA = await comEscopo(orgId, envId)(
      (tx) =>
        tx<{ id: string }[]>`
          select id from automation_f2_fortios_write_session where id = ${sessA!.id}`,
    );
    expect(vistoA).toHaveLength(1);

    const vistoB = await comEscopo(orgB!.id, envB!.id)(
      (tx) =>
        tx<{ id: string }[]>`
          select id from automation_f2_fortios_write_session where id = ${sessA!.id}`,
    );
    expect(vistoB).toHaveLength(0);
  });

  it("0056: corrida de duas sessões ativas no mesmo device deixa uma só", async () => {
    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address,
        vendor_id, platform_id, validation_state
      ) values (
        ${orgId}, ${envId}, 'dev-corrida', '203.0.113.56',
        'cisco', 'cml', 'validated'
      ) returning id`;
    const device = dev!.id;
    const inserir = () =>
      h.admin.begin((tx) => tx`
        insert into automation_f2_fortios_write_session
          (org_id, environment_id, starts_at, ends_at, authorized_by, justification, device_id)
        values (
          ${orgId}, ${envId}, now(), now() + interval '30 minutes',
          ${userId}, 'corrida f2 lab', ${device}
        )
        returning id`);

    const resultados = await Promise.allSettled([inserir(), inserir()]);
    const ok = resultados.filter((r) => r.status === "fulfilled");
    const ruim = resultados.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(ruim).toHaveLength(1);
    expect((ruim[0] as PromiseRejectedResult).reason).toMatchObject({ code: "23505" });

    const ativas = await h.admin<{ id: string }[]>`
      select id from automation_f2_fortios_write_session
       where device_id = ${device} and status = 'ativa'`;
    expect(ativas).toHaveLength(1);

    await h.admin`
      update automation_f2_fortios_write_session
         set status = 'revogada', revoked_at = now(), revoked_by = ${userId}
       where id = ${ativas[0]!.id}`;
    const [nova] = await h.admin<{ id: string }[]>`
      insert into automation_f2_fortios_write_session
        (org_id, environment_id, starts_at, ends_at, authorized_by, justification, device_id)
      values (
        ${orgId}, ${envId}, now(), now() + interval '30 minutes',
        ${userId}, 'depois da revogação', ${device}
      )
      returning id`;
    expect(nova?.id).toBeTruthy();

    await expect(
      h.owner.unsafe(readFileSync(join(MIGRATIONS, "0056_f2_fortios_one_active_session.sql"), "utf8")),
    ).resolves.toBeDefined();
  });

  it("0057: netops_app renova timeout_at e não atualiza correlation_id", async () => {
    const [priv] = await h.admin<{
      timeout_at: boolean;
      correlation_id: boolean;
      status: boolean;
    }[]>`
      select
        has_column_privilege('netops_app', 'automation_execution', 'timeout_at', 'UPDATE') as timeout_at,
        has_column_privilege('netops_app', 'automation_execution', 'correlation_id', 'UPDATE') as correlation_id,
        has_column_privilege('netops_app', 'automation_execution', 'status', 'UPDATE') as status`;
    expect(priv).toEqual({ timeout_at: true, correlation_id: false, status: true });

    await expect(
      h.app`
        update automation_execution
           set status = 'rollback_pendente',
               timeout_at = now() + interval '30 minutes',
               updated_at = now()
         where false`,
    ).resolves.toBeDefined();

    await expect(
      h.owner.unsafe(readFileSync(join(MIGRATIONS, "0057_execution_timeout_at_grant.sql"), "utf8")),
    ).resolves.toBeDefined();
  });

  it("0058: rollback humano entra na trilha e ação fora da lista continua negada", async () => {
    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.execution.rollback', 'sucesso',
          'c-0058-ok', now() + interval '90 days'
        )`,
    ).resolves.toBeDefined();

    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.execution.nao_declarada', 'sucesso',
          'c-0058-no', now() + interval '90 days'
        )`,
    ).rejects.toThrow(/audit_log_automation_action_check/);

    await expect(
      h.owner.unsafe(readFileSync(join(MIGRATIONS, "0058_audit_execution_rollback_action.sql"), "utf8")),
    ).resolves.toBeDefined();

    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.execution.rollback', 'sucesso',
          'c-0058-re', now() + interval '90 days'
        )`,
    ).resolves.toBeDefined();
  });

  it("0059: corrida de duas sessões SC-134 ativas no mesmo device deixa uma só", async () => {
    const [dev] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address,
        vendor_id, platform_id, validation_state
      ) values (
        ${orgId}, ${envId}, 'dev-sc134-corrida', '203.0.113.57',
        'cisco', 'cml', 'validated'
      ) returning id`;
    const device = dev!.id;
    const inserir = () =>
      h.admin.begin((tx) => tx`
        insert into automation_sc134_write_session
          (org_id, environment_id, starts_at, ends_at, authorized_by, justification, device_id)
        values (
          ${orgId}, ${envId}, now(), now() + interval '30 minutes',
          ${userId}, 'corrida sc134 lab', ${device}
        )
        returning id`);

    const resultados = await Promise.allSettled([inserir(), inserir()]);
    const ok = resultados.filter((r) => r.status === "fulfilled");
    const ruim = resultados.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(ruim).toHaveLength(1);
    expect((ruim[0] as PromiseRejectedResult).reason).toMatchObject({ code: "23505" });

    const ativas = await h.admin<{ id: string }[]>`
      select id from automation_sc134_write_session
       where device_id = ${device} and status = 'ativa'`;
    expect(ativas).toHaveLength(1);

    await h.admin`
      update automation_sc134_write_session
         set status = 'revogada', revoked_at = now(), revoked_by = ${userId}
       where id = ${ativas[0]!.id}`;
    const [nova] = await h.admin<{ id: string }[]>`
      insert into automation_sc134_write_session
        (org_id, environment_id, starts_at, ends_at, authorized_by, justification, device_id)
      values (
        ${orgId}, ${envId}, now(), now() + interval '30 minutes',
        ${userId}, 'depois da revogação', ${device}
      )
      returning id`;
    expect(nova?.id).toBeTruthy();

    await expect(
      h.owner.unsafe(readFileSync(join(MIGRATIONS, "0059_sc134_one_active_session.sql"), "utf8")),
    ).resolves.toBeDefined();
  });

  it("0054: command_class address_object + vendor_write_limit + trigger piloto", async () => {
    await h.admin`
      insert into automation_vendor_write_limit
        (org_id, environment_id, vendor, command_class, allowed, updated_by)
      values (${orgId}, ${envId}, 'fortios', 'address_object', true, ${userId})
      on conflict do nothing`;

    const [pb] = await h.admin<{ id: string; command_class: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
         awx_job_template_id, created_by, version)
      values (
        ${orgId}, ${envId}, 'lab-fortios-address-object', 'AO', 'address_object', 'address_object',
        ARRAY['fortios']::text[], 'jt-ao', ${userId}, 1
      ) returning id, command_class`;
    expect(pb?.command_class).toBe("address_object");

    await expect(
      h.admin`
        insert into automation_playbook
          (org_id, environment_id, slug, name, playbook_type, command_class, platforms,
           awx_job_template_id, created_by, version)
        values (
          ${orgId}, ${envId}, 'bad-ao-platform', 'Bad', 'address_object', 'address_object',
          ARRAY['cisco_ios_xe']::text[], 'jt-bad', ${userId}, 1
        )`,
    ).rejects.toThrow(/address_object exige plataforma fortios/i);
  });

  it("0054: reaplicar (DROP IF EXISTS + CREATE OR REPLACE) é idempotente", async () => {
    const sql = readFileSync(
      join(MIGRATIONS, "0054_lab_fortios_address_object_catalog.sql"),
      "utf8",
    );
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
  });

  it("device com platform_id=cml é aceito (FK pós-0050)", async () => {
    expect(deviceId).toBeTruthy();
    const [row] = await h.admin<{ platform_id: string }[]>`
      select platform_id from device where id = ${deviceId}`;
    expect(row?.platform_id).toBe("cml");
  });

  it("0060: motor indisponível entra na trilha e não vira drift", async () => {
    const sql = readFileSync(
      join(MIGRATIONS, "0060_audit_catalog_motor_unavailable.sql"),
      "utf8",
    );
    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();

    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.catalog.motor_unavailable', 'falha',
          'c-0060-ok', now() + interval '90 days'
        )`,
    ).resolves.toBeDefined();

    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.catalog.drift', 'negado',
          'c-0060-drift', now() + interval '90 days'
        )`,
    ).resolves.toBeDefined();

    await expect(
      h.admin`
        insert into audit_log (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (
          ${orgId}, ${envId}, 'automation.catalog.nao_declarada', 'falha',
          'c-0060-no', now() + interval '90 days'
        )`,
    ).rejects.toThrow(/audit_log_automation_action_check/);

    await expect(h.owner.unsafe(sql)).resolves.toBeDefined();
  });
});
