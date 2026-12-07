import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { registrarConector, timeoutEfetivo } from "@/lib/connectors/registry.js";
import { TIPOS_ACEITOS, definirPrazo, prazoVigente } from "@/lib/retention/policy.js";

/**
 * T338/T339 · Retenção de `connector_check` e tempo limite por ambiente.
 *
 * Duas lacunas que a convergência apontou e que tinham a mesma forma: a spec
 * declarava e o banco não sustentava. `connector_check` era somente-adição sem
 * prazo — uma tabela que só cresce, com boa reputação —, e FR-046 pedia tempo
 * limite por ambiente onde só havia por conector.
 */
describe("retenção e tempo limite de conector", () => {
  let h: Harness;
  let org: string, env: string, envRapido: string, usuario: string, credencial: string;

  const comEscopo = <T>(ambiente: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${ambiente}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Retencao', 'retencao') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [e2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug, connector_timeout_ms)
      values (${org}, 'lab', 'lab', 1200) returning id`;
    envRapido = e2!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('ret@test', 'h') returning id`;
    usuario = u!.id;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred', 'api_token', 'p/c', ${usuario}) returning id`;
    credencial = c!.id;
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  // ------------------------------------------------------------ T339 · timeout

  it("o ambiente traz um padrão de 5 segundos (FR-046)", async () => {
    const [linha] = await h.admin<{ ms: number }[]>`
      select connector_timeout_ms as ms from environment where id = ${env}`;
    expect(linha!.ms).toBe(5000);
  });

  it("conector SEM tempo próprio HERDA o do ambiente", async () => {
    const c = await comEscopo(env, (tx) =>
      registrarConector(tx, { orgId: org, environmentId: env }, usuario, "t-1", {
        kind: "nautobot", baseUrl: "https://herda.cliente.test", credentialId: credencial,
      }),
    );
    // `null` é HERDA, e não "sem limite". A diferença aparece no efetivo.
    expect(c.timeoutMs).toBeNull();
    expect(await comEscopo(env, (tx) => timeoutEfetivo(tx, c.id))).toBe(5000);
  });

  it("conector COM tempo próprio sobrepõe o do ambiente", async () => {
    const c = await comEscopo(env, (tx) =>
      registrarConector(tx, { orgId: org, environmentId: env }, usuario, "t-2", {
        kind: "oxidized", baseUrl: "https://fixa.cliente.test", credentialId: credencial,
        timeoutMs: 9000,
      }),
    );
    expect(c.timeoutMs).toBe(9000);
    expect(await comEscopo(env, (tx) => timeoutEfetivo(tx, c.id))).toBe(9000);
  });

  it("mudar o padrão do ambiente alcança quem HERDA e poupa quem sobrepõe", async () => {
    await h.admin`update environment set connector_timeout_ms = 2500 where id = ${env}`;
    const conectores = await comEscopo(env, (tx) =>
      tx<{ id: string; timeout_ms: number | null }[]>`
        select id, timeout_ms from connector order by base_url`,
    );
    const herda = conectores.find((c) => c.timeout_ms === null)!;
    const sobrepoe = conectores.find((c) => c.timeout_ms !== null)!;
    // É a razão de FR-046 pedir "por ambiente": numa instalação com dezenas de
    // conectores, mudar a política não pode virar dezenas de edições — e a que
    // alguém esquecesse ficaria fora dela sem aparecer em lugar nenhum.
    expect(await comEscopo(env, (tx) => timeoutEfetivo(tx, herda.id))).toBe(2500);
    expect(await comEscopo(env, (tx) => timeoutEfetivo(tx, sobrepoe.id))).toBe(9000);
    await h.admin`update environment set connector_timeout_ms = 5000 where id = ${env}`;
  });

  it("cada AMBIENTE tem o seu padrão", async () => {
    const [c2] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${envRapido}, 'cred-lab', 'api_token', 'p/lab', ${usuario}) returning id`;
    const c = await comEscopo(envRapido, (tx) =>
      registrarConector(tx, { orgId: org, environmentId: envRapido }, usuario, "t-3", {
        kind: "nautobot", baseUrl: "https://lab.cliente.test", credentialId: c2!.id,
      }),
    );
    // Laboratório com exigência de produção gera alarme que se aprende a
    // ignorar; produção com exigência de laboratório não protege ninguém.
    expect(await comEscopo(envRapido, (tx) => timeoutEfetivo(tx, c.id))).toBe(1200);
  });

  it("o banco recusa tempo fora da faixa, no ambiente e no conector", async () => {
    await expect(
      h.admin`update environment set connector_timeout_ms = 60000 where id = ${env}`,
    ).rejects.toThrow();
    await expect(
      h.admin`update connector set timeout_ms = 100 where environment_id = ${env}`,
    ).rejects.toThrow();
  });

  // ------------------------------------------------------------ T338 · retenção

  it("`connector_check` é um tipo de retenção aceito", () => {
    expect([...TIPOS_ACEITOS]).toContain("connector_check");
  });

  it("a política por tipo vale para o histórico de conector, e NUNCA encurta", async () => {
    await comEscopo(env, async (tx) => {
      // O padrão da instalação é 90 dias. Pedir 30 é pedido legítimo que a
      // regra recusa: retenção não é meio de contornar imutabilidade (SR-009).
      const curto = await definirPrazo(tx, "connector_check", 30);
      expect(curto.aplicado).toBe(false);
      expect(curto.motivo).toBe("nunca_encurta");
      expect(curto.vigente.retentionDays).toBe(90);

      const longo = await definirPrazo(tx, "connector_check", 365);
      expect(longo.aplicado).toBe(true);
      const p = await prazoVigente(tx, "connector_check");
      expect(p.retentionDays).toBe(365);
      expect(p.scopeKind).toBe("connector_check");
    });
  });

  it("o prazo é gravado NA LINHA, na hora da verificação", async () => {
    const [c] = await comEscopo(env, (tx) =>
      tx<{ id: string }[]>`select id from connector limit 1`,
    );
    await h.admin`
      insert into connector_check
        (org_id, environment_id, connector_id, state, duration_ms, correlation_id, retention_until)
      values (${org}, ${env}, ${c!.id}, 'disponivel', 10, 'ret-1', now() + interval '30 days')`;
    const [linha] = await h.admin<{ retention_until: Date }[]>`
      select retention_until from connector_check where correlation_id = 'ret-1'`;
    // Calcular no descarte julgaria um registro antigo pela política de hoje —
    // encurtar retroativamente o que já está guardado é usar retenção para
    // contornar imutabilidade (SR-009).
    expect(linha!.retention_until.getTime()).toBeGreaterThan(Date.now());
  });

  it("`retention_until` é obrigatório: não há linha sem prazo", async () => {
    const [c] = await comEscopo(env, (tx) =>
      tx<{ id: string }[]>`select id from connector limit 1`,
    );
    // Nulo aqui seria retenção infinita por omissão — invisível para o descarte
    // e oposto ao que a política declara.
    await expect(
      h.admin`
        insert into connector_check
          (org_id, environment_id, connector_id, state, duration_ms, correlation_id, retention_until)
        values (${org}, ${env}, ${c!.id}, 'disponivel', 10, 'ret-nulo', null)`,
    ).rejects.toThrow();
  });

  // O DESCARTE em si vive em `admin-scripts-psql.spec.ts`, com `psql` de
  // verdade: o script usa `\set`, `SET LOCAL row_security` e tabela temporária
  // `ON COMMIT DROP`, e rodá-lo por outro caminho provaria outro programa. Foi
  // a lição que o 1A.1 já pagou uma vez.

  it("a APLICAÇÃO não descarta: o privilégio é do papel administrativo", async () => {
    // O descarte é ato de plataforma, sob papel separado, fora da aplicação.
    await expect(
      comEscopo(env, (tx) => tx`delete from connector_check`),
    ).rejects.toThrow();
  });
});
