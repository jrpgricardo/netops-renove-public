import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { withScope } from "../../lib/scope/context.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T642 · Views `copilot_v_*` não ignoram RLS (SR-001, SR-004).
 *
 * Após 0031: `security_invoker=true` + filtro explícito por
 * `current_setting('app.current_org'|'_env')`. Provas:
 * - org/ambiente vizinho invisível sob `withScope`;
 * - sem escopo → conjunto vazio (falha fechada);
 * - `netops_app` lê via view; papel inadequado de aplicação não vê cross-tenant
 *   (mesmo caminho que o retriever usa).
 */

const VIEWS_TENANT = [
  "copilot_v_device",
  "copilot_v_validation",
  "copilot_v_discovery",
  "copilot_v_connector",
  "copilot_v_sync_run",
  "copilot_v_reconciliation_candidate",
  "copilot_v_validation_raw",
] as const;

/** Alert (0013) pode incluir linhas de sistema; audit_summary segue só tenant. */
const VIEWS_COM_SISTEMA = ["copilot_v_alert"] as const;

const TODAS_VIEWS = [
  ...VIEWS_TENANT,
  ...VIEWS_COM_SISTEMA,
  "copilot_v_audit_summary",
] as const;

describe("views copilot_v_* — security_invoker e isolamento (T642)", () => {
  let h: Harness;
  let orgA: string, orgB: string, envA: string, envA2: string, envB: string;
  let userA: string;
  let deviceA: string, deviceB: string, deviceALab: string;
  let alertA: string, alertB: string;
  let syncCorrB: string;

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('views-a', ${`views-a-${Date.now()}`}) returning id`;
    orgA = oA!.id;
    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('views-b', ${`views-b-${Date.now()}`}) returning id`;
    orgB = oB!.id;

    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgA}, 'prod', 'prod') returning id`;
    envA = eA!.id;
    const [eA2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgA}, 'lab', 'lab') returning id`;
    envA2 = eA2!.id;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${orgB}, 'prod', 'prod') returning id`;
    envB = eB!.id;

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values (${`views-user-${Date.now()}@test`}, ${await hashPassword("senha-longa-de-teste")})
      returning id`;
    userA = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${orgA}, ${envA}, ${userA}, 'engenheiro')`;

    const [dA] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${orgA}, ${envA}, 'dev-a', '10.1.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    deviceA = dA!.id;

    const [dB] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${orgB}, ${envB}, 'dev-b', '10.2.0.1', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    deviceB = dB!.id;

    const [dA2] = await h.admin<{ id: string }[]>`
      insert into device (
        org_id, environment_id, name, management_address, management_port,
        vendor_id, platform_id, site, origin, inventory_state, validation_state
      ) values (
        ${orgA}, ${envA2}, 'dev-a-lab', '10.1.0.2', 22,
        'cisco', 'ios-xe', 'DC', 'manual', 'pending_reconciliation', 'stale'
      ) returning id`;
    deviceALab = dA2!.id;

    for (const [org, env, device, user] of [
      [orgA, envA, deviceA, userA],
      [orgB, envB, deviceB, userA],
    ] as const) {
      const [va] = await h.admin<{ id: string }[]>`
        insert into validation_attempt (
          org_id, environment_id, device_id, initiated_by, auth_method,
          verdict, job_jti, correlation_id, finished_at
        ) values (
          ${org}, ${env}, ${device}, ${user}, 'ssh_password',
          'success', ${`jti-${device.slice(0, 8)}`}, ${`c-${device.slice(0, 8)}`}, now()
        ) returning id`;
      const [disc] = await h.admin<{ id: string }[]>`
        insert into discovery_result (
          org_id, environment_id, validation_attempt_id, device_id, collected_at
        ) values (${org}, ${env}, ${va!.id}, ${device}, now()) returning id`;
      await h.admin`
        insert into discovery_raw (
          org_id, environment_id, discovery_result_id, content_redacted, retention_until
        ) values (
          ${org}, ${env}, ${disc!.id}, ${`raw-${device}`}, now() + interval '7 days'
        )`;
    }

    const [vaLab] = await h.admin<{ id: string }[]>`
      insert into validation_attempt (
        org_id, environment_id, device_id, initiated_by, auth_method,
        verdict, job_jti, correlation_id, finished_at
      ) values (
        ${orgA}, ${envA2}, ${deviceALab}, ${userA}, 'ssh_password',
        'success', ${`jti-lab-${Date.now()}`}, ${`c-lab-${Date.now()}`}, now()
      ) returning id`;
    await h.admin`
      insert into discovery_result (
        org_id, environment_id, validation_attempt_id, device_id, collected_at
      ) values (${orgA}, ${envA2}, ${vaLab!.id}, ${deviceALab}, now())`;

    const [credA] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${orgA}, ${envA}, 'cred-a', 'ssh_password', 'netops/cred-a', ${userA}) returning id`;
    const [credB] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${orgB}, ${envB}, 'cred-b', 'ssh_password', 'netops/cred-b', ${userA}) returning id`;

    const [connA] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id, status)
      values (${orgA}, ${envA}, 'nautobot', 'https://a.example.test', ${credA!.id}, 'ativo')
      returning id`;
    const [connB] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id, status)
      values (${orgB}, ${envB}, 'nautobot', 'https://b.example.test', ${credB!.id}, 'ativo')
      returning id`;

    const [runA] = await h.admin<{ id: string }[]>`
      insert into sync_run (org_id, environment_id, connector_id, status, correlation_id)
      values (${orgA}, ${envA}, ${connA!.id}, 'succeeded', ${`sync-a-${Date.now()}`}) returning id`;
    const [runB] = await h.admin<{ id: string; correlation_id: string }[]>`
      insert into sync_run (org_id, environment_id, connector_id, status, correlation_id)
      values (${orgB}, ${envB}, ${connB!.id}, 'succeeded', ${`sync-b-${Date.now()}`})
      returning id, correlation_id`;
    syncCorrB = runB!.correlation_id;

    await h.admin`
      insert into reconciliation_candidate (
        org_id, environment_id, sync_run_id, local_device_id,
        nautobot_external_id, match_kind, nautobot_name, nautobot_site, nautobot_address
      ) values
        (${orgA}, ${envA}, ${runA!.id}, ${deviceA}, 'nb-a', 'ip_site', 'A', 'DC', '10.1.0.1'),
        (${orgB}, ${envB}, ${runB!.id}, ${deviceB}, 'nb-b', 'ip_site', 'B', 'DC', '10.2.0.1')`;

    const [aA] = await h.admin<{ id: string }[]>`
      insert into alert (
        org_id, environment_id, component, severity, state, runbook_ref, correlation_id
      ) values (
        ${orgA}, ${envA}, 'trilha', 'critico', 'aberto', 'docs/runbooks/x.md', ${`al-a-${Date.now()}`}
      ) returning id`;
    alertA = aA!.id;
    const [aB] = await h.admin<{ id: string }[]>`
      insert into alert (
        org_id, environment_id, component, severity, state, runbook_ref, correlation_id
      ) values (
        ${orgB}, ${envB}, 'trilha', 'critico', 'aberto', 'docs/runbooks/x.md', ${`al-b-${Date.now()}`}
      ) returning id`;
    alertB = aB!.id;

    await h.admin`
      insert into alert (
        org_id, environment_id, component, severity, state, runbook_ref, correlation_id
      ) values (
        null, null, 'trilha', 'atencao', 'aberto', 'docs/runbooks/sistema.md', ${`al-sys-${Date.now()}`}
      )`;

    await h.admin`
      insert into audit_log (
        org_id, environment_id, action, outcome, target_type, target_id,
        correlation_id, retention_until
      ) values
        (${orgA}, ${envA}, 'device.read', 'sucesso', 'device', ${deviceA},
         ${`aud-a-${Date.now()}`}, now() + interval '90 days'),
        (${orgB}, ${envB}, 'device.read', 'sucesso', 'device', ${deviceB},
         ${`aud-b-${Date.now()}`}, now() + interval '90 days')`;
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("security_invoker=true em TODAS as views copilot_v_* do schema (nenhuma fica de fora)", async () => {
    const rows = await h.admin<{ relname: string; reloptions: string[] | null }[]>`
      select c.relname, c.reloptions
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relkind = 'v'
         and c.relname like 'copilot_v_%'`;
    expect(rows.length).toBeGreaterThanOrEqual(TODAS_VIEWS.length);
    for (const v of rows) {
      const opts = (v.reloptions ?? []).join(",");
      expect(opts, v.relname).toMatch(/security_invoker=true/);
    }
  });

  it("com escopo A, nenhuma view tenant devolve id da org B", async () => {
    for (const view of VIEWS_TENANT) {
      const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
        tx.unsafe(`select * from ${view}`),
      );
      const blob = JSON.stringify(rows);
      expect(blob, view).not.toContain(deviceB);
      expect(blob, view).not.toContain("dev-b");
      expect(blob, view).not.toContain("raw-" + deviceB);
      expect(blob, view).not.toContain("nb-b");
      expect(blob, view).not.toContain("b.example.test");
      expect(blob, view).not.toContain(syncCorrB);
    }
  });

  it("ambiente cruzado na mesma org: prod não vê dispositivo do lab", async () => {
    const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ id: string; name: string }[]>`select id, name from copilot_v_device`,
    );
    const ids = rows.map((r) => r.id);
    expect(rows.map((r) => r.name)).toContain("dev-a");
    expect(rows.map((r) => r.name)).not.toContain("dev-a-lab");
    expect(ids).toContain(deviceA);
    expect(ids).not.toContain(deviceALab);
  });

  it("ambiente cruzado: prod não vê validação do lab", async () => {
    const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ device_id: string }[]>`select device_id from copilot_v_validation`,
    );
    const ids = rows.map((r) => r.device_id);
    expect(ids).toContain(deviceA);
    expect(ids).not.toContain(deviceALab);
  });

  it("alerta: escopo A vê alerta próprio e de sistema, não o da org B", async () => {
    const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ id: string; runbook_ref: string }[]>`select id, runbook_ref from copilot_v_alert`,
    );
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(alertA);
    expect(ids).not.toContain(alertB);
    expect(rows.some((r) => r.runbook_ref.includes("sistema"))).toBe(true);
  });

  it("auditoria: escopo A não vê evento da org B", async () => {
    const rows = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ target_id: string }[]>`select target_id from copilot_v_audit_summary where action = 'device.read'`,
    );
    const ids = rows.map((r) => r.target_id);
    expect(ids).toContain(deviceA);
    expect(ids).not.toContain(deviceB);
  });

  it("current_org/current_env toleram GUC vazio sem erro de cast", async () => {
    const [meta] = await h.admin<{ lang: string; src: string }[]>`
      select l.lanname as lang, p.prosrc as src
        from pg_proc p
        join pg_language l on l.oid = p.prolang
       where p.proname = 'current_org'
       order by p.oid desc limit 1`;
    expect(meta?.lang, JSON.stringify(meta)).toBe("plpgsql");

    const [def] = await h.admin<{ definition: string }[]>`
      select definition from pg_views where viewname = 'copilot_v_device'`;
    expect(def?.definition ?? "", def?.definition).toMatch(/current_org/);

    await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${""}, true),
                      set_config('app.current_env', ${""}, true)`;
      const [r] = await tx<{ o: string | null; e: string | null }[]>`
        select current_org()::text as o, current_env()::text as e`;
      expect(r).toEqual({ o: null, e: null });

      // Tabela base (só RLS) vs view (filtro + RLS).
      const base = await tx`select id from device limit 3`;
      expect(base).toEqual([]);
      const rows = await tx`select id from copilot_v_device limit 3`;
      expect(rows).toEqual([]);
    });
  });

  it("sem escopo fixado, as views tenant devolvem vazio (falha fechada)", async () => {
    // Após withScopes anteriores o pool pode ter GUC residual ''; current_org
    // em plpgsql (0031) devolve NULL e a view/RLS seguem falha fechada.
    for (const view of VIEWS_TENANT) {
      const rows = await h.app.unsafe(`select * from ${view} limit 5`);
      expect(rows, view).toEqual([]);
    }
  });

  it("papel sem GRANT na view é recusado (leitura direta inadequada)", async () => {
    for (const view of TODAS_VIEWS) {
      await expect(h.owner.unsafe(`select * from ${view} limit 1`), view).rejects.toThrow(
        /permission denied/i,
      );
    }
  });

  it("sem escopo, alerta de tenant some; sistema pode permanecer (espelha RLS 0013)", async () => {
    const rows = await h.app<{ id: string; runbook_ref: string }[]>`
      select id, runbook_ref from copilot_v_alert`;
    const ids = rows.map((r) => r.id);
    expect(ids).not.toContain(alertA);
    expect(ids).not.toContain(alertB);
    const audit = await h.app`select target_id from copilot_v_audit_summary limit 5`;
    expect(audit).toEqual([]);
  });

  it("identificador direto da org B sob escopo A não retorna linha", async () => {
    const r = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ id: string }[]>`select id from copilot_v_device where id = ${deviceB}`,
    );
    expect(r).toEqual([]);
  });

  it("contagem sob escopo A é estritamente menor que a união admin das duas orgs", async () => {
    const [appCount] = await withScope(h.app, { orgId: orgA, environmentId: envA }, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from copilot_v_device`,
    );
    const [adminCount] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from device
       where id in (${deviceA}, ${deviceB}) and archived_at is null`;
    expect(Number(appCount!.n)).toBe(1);
    expect(Number(adminCount!.n)).toBe(2);
  });

  it("definição das views filtra por escopo (current_org/current_env ou current_setting)", async () => {
    const defs = await h.admin<{ viewname: string; definition: string }[]>`
      select viewname, definition from pg_views
       where schemaname = 'public' and viewname like 'copilot_v_%'`;
    expect(defs.length).toBeGreaterThanOrEqual(TODAS_VIEWS.length);
    for (const v of defs) {
      const d = v.definition;
      const viaFn = /current_org\s*\(/.test(d) && /current_env\s*\(/.test(d);
      const viaGuc =
        /current_setting\s*\(\s*'app\.current_org'/.test(d) &&
        /current_setting\s*\(\s*'app\.current_env'/.test(d);
      expect(viaFn || viaGuc, v.viewname).toBe(true);
    }
  });
});
