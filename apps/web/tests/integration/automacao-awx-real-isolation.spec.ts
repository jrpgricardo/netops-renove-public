import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { getPlaybook } from "../../lib/automacao/catalog.js";
import { DomainError } from "../../lib/api/session.js";

/**
 * T1026 / T1070 · Isolamento org A vs B — tabelas AWX Real (migração 0043).
 *
 * Três tabelas criadas em 0043, todas com FORCE RLS + policy par (org, env):
 *   - automation_awx_instance  (instância AWX dedicada)
 *   - automation_inventory_binding  (binding device ↔ inventário AWX lab)
 *   - automation_playbook_alignment (snapshot gate de drift, somente-adição)
 *
 * Superfícies cobertas para cada tabela:
 *   1. Identificação direta — A não alcança linha de B por id
 *   2. Listagem — A vê só as próprias linhas
 *   3. Contagem — agregação não vaza existência alheia
 *   4. INSERT cross-tenant rejeitado pelo CHECK/RLS
 *   5. UPDATE de linha de B ignorado silenciosamente pela RLS
 *   6. Privilege checks — DELETE negado onde inaplicável; UPDATE negado em alignment
 *
 * ATENÇÃO: este spec exige Testcontainers (PostgreSQL real + migrações).
 *          Rodar apenas na VM Linux com Docker Engine nativo.
 */

describe("T1026/T1070 — isolamento AWX Real (0043): automation_awx_instance", () => {
  let h: Harness;
  let orgA: string, envA: string;
  let orgB: string, envB: string;
  let userA: string;
  let instanceA: string, instanceB: string;

  const comEscopo = <T>(
    org: string,
    env: string,
    fn: (tx: postgres.TransactionSql) => Promise<T>,
  ) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('awx-iso-a', 'awx-iso-a') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oA!.id}, 'lab', 'lab') returning id`;
    orgA = oA!.id;
    envA = eA!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('awx-iso-b', 'awx-iso-b') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oB!.id}, 'lab', 'lab') returning id`;
    orgB = oB!.id;
    envB = eB!.id;

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('awx-iso@test', 'h') returning id`;
    userA = u!.id;

    // Instância AWX para orgA
    const [iA] = await h.admin<{ id: string }[]>`
      insert into automation_awx_instance
        (org_id, environment_id, label, status, updated_by)
      values (${orgA}, ${envA}, 'awx-lab-a', 'saudavel', ${userA})
      returning id`;
    instanceA = iA!.id;

    // Instância AWX para orgB (insert via admin — sem RLS)
    const [iB] = await h.admin<{ id: string }[]>`
      insert into automation_awx_instance
        (org_id, environment_id, label, status, updated_by)
      values (${orgB}, ${envB}, 'awx-lab-b', 'saudavel', ${userA})
      returning id`;
    instanceB = iB!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("por IDENTIFICADOR DIRETO: A não alcança instância de B", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ id: string }[]>`select id from automation_awx_instance where id = ${instanceB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só a própria instância", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) => tx<{ id: string }[]>`select id from automation_awx_instance`,
    );
    expect(linhas.map((l) => l.id)).toContain(instanceA);
    expect(linhas.map((l) => l.id)).not.toContain(instanceB);
  });

  it("por CONTAGEM: agregação não vaza existência alheia", async () => {
    const [linha] = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ n: string }[]>`select count(*)::text as n from automation_awx_instance`,
    );
    expect(linha!.n).toBe("1");
  });

  it("A não consegue INSERIR instância no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into automation_awx_instance
             (org_id, environment_id, label, status, updated_by)
           values (${orgB}, ${envB}, 'invasao', 'declarada', ${userA})`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("UPDATE de instância de B por A não altera o registro", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`update automation_awx_instance set status = 'indisponivel' where id = ${instanceB}`,
    );
    const [linha] = await h.admin<{ status: string }[]>`
      select status from automation_awx_instance where id = ${instanceB}`;
    expect(linha!.status).toBe("saudavel");
  });

  it("DELETE em automation_awx_instance é negado à aplicação", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'automation_awx_instance', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });

  it("label de B não aparece para A em SELECT *", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ label: string }[]>`select label from automation_awx_instance`,
    );
    const labels = linhas.map((l) => l.label);
    expect(labels).toContain("awx-lab-a");
    expect(labels).not.toContain("awx-lab-b");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// automation_inventory_binding
// ─────────────────────────────────────────────────────────────────────────────

describe("T1026/T1070 — isolamento AWX Real (0043): automation_inventory_binding", () => {
  let h: Harness;
  let orgA: string, envA: string;
  let orgB: string, envB: string;
  let userA: string;
  let deviceA: string, deviceB: string;
  let bindingA: string, bindingB: string;

  const comEscopo = <T>(
    org: string,
    env: string,
    fn: (tx: postgres.TransactionSql) => Promise<T>,
  ) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('bind-iso-a', 'bind-iso-a') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oA!.id}, 'lab', 'lab') returning id`;
    orgA = oA!.id;
    envA = eA!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('bind-iso-b', 'bind-iso-b') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oB!.id}, 'lab', 'lab') returning id`;
    orgB = oB!.id;
    envB = eB!.id;

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('bind-iso@test', 'h') returning id`;
    userA = u!.id;

    // Dispositivos em cada org (RLS de device é separada)
    const [dA] = await h.admin<{ id: string }[]>`
      insert into device
        (org_id, environment_id, name, management_address, vendor_id, platform_id, validation_state)
      values (${orgA}, ${envA}, 'sim-iosxe-a', '10.1.0.1', 'cisco', 'ios-xe', 'validated')
      returning id`;
    deviceA = dA!.id;

    const [dB] = await h.admin<{ id: string }[]>`
      insert into device
        (org_id, environment_id, name, management_address, vendor_id, platform_id, validation_state)
      values (${orgB}, ${envB}, 'sim-iosxe-b', '10.2.0.1', 'cisco', 'ios-xe', 'validated')
      returning id`;
    deviceB = dB!.id;

    // Bindings via admin
    const [bA] = await h.admin<{ id: string }[]>`
      insert into automation_inventory_binding
        (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
      values (${orgA}, ${envA}, ${deviceA}, 'simulador_iosxe_vlan', 'lab-iosxe-a', ${userA})
      returning id`;
    bindingA = bA!.id;

    const [bB] = await h.admin<{ id: string }[]>`
      insert into automation_inventory_binding
        (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
      values (${orgB}, ${envB}, ${deviceB}, 'simulador_iosxe_vlan', 'lab-iosxe-b', ${userA})
      returning id`;
    bindingB = bB!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("por IDENTIFICADOR DIRETO: A não alcança binding de B", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ id: string }[]>`select id from automation_inventory_binding where id = ${bindingB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só o próprio binding", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) => tx<{ id: string }[]>`select id from automation_inventory_binding`,
    );
    expect(linhas.map((l) => l.id)).toContain(bindingA);
    expect(linhas.map((l) => l.id)).not.toContain(bindingB);
  });

  it("por CONTAGEM: agregação não vaza existência alheia", async () => {
    const [linha] = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ n: string }[]>`select count(*)::text as n from automation_inventory_binding`,
    );
    expect(linha!.n).toBe("1");
  });

  it("A não consegue INSERIR binding no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into automation_inventory_binding
             (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
           values (${orgB}, ${envB}, ${deviceB}, 'simulador_fortios_policy', 'invasao', ${userA})`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("lab_class fora do piloto é rejeitado por CHECK", async () => {
    await expect(
      h.admin`
        insert into automation_inventory_binding
          (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
        values (${orgA}, ${envA}, ${deviceA}, 'classe_invalida', 'lab-x', ${userA})`,
    ).rejects.toThrow(/check constraint|lab_class/i);
  });

  it("lab_class lab_routeros_vlan é aceito (W1 / ADR-0037)", async () => {
    const [row] = await h.admin<{ lab_class: string }[]>`
      insert into automation_inventory_binding
        (org_id, environment_id, device_id, lab_class, inventory_name, created_by)
      values (${orgA}, ${envA}, ${deviceA}, 'lab_routeros_vlan', 'lab-routeros-logical', ${userA})
      returning lab_class`;
    expect(row!.lab_class).toBe("lab_routeros_vlan");
  });

  it("UPDATE de binding de B por A não altera o registro", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`update automation_inventory_binding set active = false where id = ${bindingB}`,
    );
    const [linha] = await h.admin<{ active: boolean }[]>`
      select active from automation_inventory_binding where id = ${bindingB}`;
    expect(linha!.active).toBe(true);
  });

  it("DELETE em automation_inventory_binding é negado à aplicação", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'automation_inventory_binding', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });

  it("inventory_name de B não aparece na listagem de A", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ inventory_name: string }[]>`select inventory_name from automation_inventory_binding`,
    );
    const nomes = linhas.map((l) => l.inventory_name);
    expect(nomes).toContain("lab-iosxe-a");
    expect(nomes).not.toContain("lab-iosxe-b");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// automation_playbook_alignment (somente-adição)
// ─────────────────────────────────────────────────────────────────────────────

describe("T1026/T1070 — isolamento AWX Real (0043): automation_playbook_alignment", () => {
  let h: Harness;
  let orgA: string, envA: string;
  let orgB: string, envB: string;
  let userA: string;
  let playbookA: string, playbookB: string;
  let alignA: string, alignB: string;

  const comEscopo = <T>(
    org: string,
    env: string,
    fn: (tx: postgres.TransactionSql) => Promise<T>,
  ) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();

    const [oA] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('align-iso-a', 'align-iso-a') returning id`;
    const [eA] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oA!.id}, 'lab', 'lab') returning id`;
    orgA = oA!.id;
    envA = eA!.id;

    const [oB] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('align-iso-b', 'align-iso-b') returning id`;
    const [eB] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${oB!.id}, 'lab', 'lab') returning id`;
    orgB = oB!.id;
    envB = eB!.id;

    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('align-iso@test', 'h') returning id`;
    userA = u!.id;

    // Playbooks (lab_only=true por default em 0043)
    const [pbA] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class,
         platforms, awx_job_template_id, created_by, version)
      values
        (${orgA}, ${envA}, 'pb-align-a', 'Align A', 'vlan', 'vlan',
         ARRAY['cisco_ios_xe']::text[], 'jt-align-a', ${userA}, 1)
      returning id`;
    playbookA = pbA!.id;

    const [pbB] = await h.admin<{ id: string }[]>`
      insert into automation_playbook
        (org_id, environment_id, slug, name, playbook_type, command_class,
         platforms, awx_job_template_id, created_by, version)
      values
        (${orgB}, ${envB}, 'pb-align-b', 'Align B', 'vlan', 'vlan',
         ARRAY['cisco_ios_xe']::text[], 'jt-align-b', ${userA}, 1)
      returning id`;
    playbookB = pbB!.id;

    // Snapshots de alinhamento via admin
    const [aA] = await h.admin<{ id: string }[]>`
      insert into automation_playbook_alignment
        (org_id, environment_id, playbook_id, template_found, hash_matches,
         inventory_lab_only, result, checked_by)
      values (${orgA}, ${envA}, ${playbookA}, true, true, true, 'alinhado', 'system')
      returning id`;
    alignA = aA!.id;

    const [aB] = await h.admin<{ id: string }[]>`
      insert into automation_playbook_alignment
        (org_id, environment_id, playbook_id, template_found, hash_matches,
         inventory_lab_only, result, checked_by)
      values (${orgB}, ${envB}, ${playbookB}, false, false, false, 'awx_drift', 'system')
      returning id`;
    alignB = aB!.id;
  }, 600_000);

  afterAll(async () => {
    await h?.stop();
  }, 60_000);

  it("por IDENTIFICADOR DIRETO: A não alcança snapshot de alinhamento de B", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ id: string }[]>`select id from automation_playbook_alignment where id = ${alignB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("GET de playbook por id: A lê o próprio e não o de B", async () => {
    const proprio = await comEscopo(orgA, envA, (tx) => getPlaybook(tx, playbookA));
    expect(proprio.slug).toBe("pb-align-a");
    expect(proprio).not.toHaveProperty("awx_job_template_id");

    const alheio = await comEscopo(orgA, envA, (tx) => getPlaybook(tx, playbookB)).then(
      () => null,
      (err: unknown) => err,
    );
    expect(alheio).toBeInstanceOf(DomainError);
    expect((alheio as DomainError).code).toBe("playbook_nao_catalogado");
    expect((alheio as DomainError).status).toBe(404);
  });

  it("por LISTAGEM: A vê só os próprios snapshots", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) => tx<{ id: string }[]>`select id from automation_playbook_alignment`,
    );
    expect(linhas.map((l) => l.id)).toContain(alignA);
    expect(linhas.map((l) => l.id)).not.toContain(alignB);
  });

  it("por CONTAGEM: agregação não vaza existência alheia", async () => {
    const [linha] = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ n: string }[]>`select count(*)::text as n from automation_playbook_alignment`,
    );
    expect(linha!.n).toBe("1");
  });

  it("A não consegue INSERIR snapshot no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into automation_playbook_alignment
             (org_id, environment_id, playbook_id, template_found, hash_matches,
              inventory_lab_only, result, checked_by)
           values (${orgB}, ${envB}, ${playbookB}, true, true, true, 'alinhado', 'invasor')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("result de B (awx_drift) não aparece na listagem de A", async () => {
    const linhas = await comEscopo(
      orgA,
      envA,
      (tx) =>
        tx<{ result: string }[]>`select result from automation_playbook_alignment`,
    );
    const results = linhas.map((l) => l.result);
    expect(results).toContain("alinhado");
    expect(results).not.toContain("awx_drift");
  });

  it("UPDATE em automation_playbook_alignment é negado à aplicação (somente-adição)", async () => {
    const [g] = await h.app<{ upd: boolean }[]>`
      select has_table_privilege(current_user, 'automation_playbook_alignment', 'UPDATE') as upd`;
    expect(g!.upd).toBe(false);
  });

  it("DELETE em automation_playbook_alignment é negado à aplicação (somente-adição)", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'automation_playbook_alignment', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });

  it("result inválido é rejeitado por CHECK", async () => {
    await expect(
      h.admin`
        insert into automation_playbook_alignment
          (org_id, environment_id, playbook_id, template_found, hash_matches,
           inventory_lab_only, result, checked_by)
        values (${orgA}, ${envA}, ${playbookA}, true, true, true, 'resultado_invalido', 'system')`,
    ).rejects.toThrow(/check constraint|result/i);
  });
});
