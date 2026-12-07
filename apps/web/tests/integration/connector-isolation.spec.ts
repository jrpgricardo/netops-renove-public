import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T310 · Isolamento do conector entre organizações (FR-004, SR-001).
 *
 * Escrito ANTES da implementação. Um conector mal isolado entrega ao vizinho o
 * endereço interno do cliente e a referência da credencial que o acessa — e o
 * endereço de um Nautobot é, por si só, informação sobre a rede de terceiro.
 *
 * Quatro superfícies, porque uma política pode estar certa numa e errada na
 * outra: identificador direto, listagem, contagem e o histórico de verificações.
 */
describe("isolamento do conector", () => {
  let h: Harness;
  let orgA: string, envA: string, conectorA: string;
  let orgB: string, envB: string, conectorB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const criarPar = async (nome: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`dono@${nome}.test`}, 'h')
      returning id`;
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential
        (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${o!.id}, ${e!.id}, ${`cred-${nome}`}, 'api_token',
              ${`org/${o!.id}/env/${e!.id}/credential/cred-${nome}`}, ${u!.id})
      returning id`;
    const [k] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${o!.id}, ${e!.id}, 'nautobot', ${`https://nautobot.${nome}.test`}, ${c!.id})
      returning id`;
    await h.admin`
      insert into connector_check
        (org_id, environment_id, connector_id, state, duration_ms, correlation_id,
         retention_until)
      values (${o!.id}, ${e!.id}, ${k!.id}, 'disponivel', 120, ${`c-${nome}`},
              now() + interval '90 days')`;
    return { org: o!.id, env: e!.id, conector: k!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, conector: conectorA } = await criarPar("orga"));
    ({ org: orgB, env: envB, conector: conectorB } = await criarPar("orgb"));
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("por IDENTIFICADOR DIRETO: A não alcança o conector de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from connector where id = ${conectorB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só o próprio", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from connector`,
    );
    expect(linhas.map((l) => l.id)).toEqual([conectorA]);
  });

  it("por CONTAGEM: a agregação não vaza a existência do conector alheio", async () => {
    const [linha] = await comEscopo(orgA, envA, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from connector`,
    );
    expect(linha!.n).toBe("1");
  });

  it("o ENDEREÇO de B não aparece para A em consulta nenhuma", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ base_url: string }[]>`select base_url from connector`,
    );
    // O endereço de um Nautobot é informação sobre a rede de terceiro.
    expect(linhas.map((l) => l.base_url)).not.toContain("https://nautobot.orgb.test");
  });

  it("o HISTÓRICO de verificações de B é invisível para A", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ connector_id: string }[]>`select connector_id from connector_check`,
    );
    expect(linhas.map((l) => l.connector_id)).toEqual([conectorA]);
  });

  it("A não consegue REGISTRAR conector no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, async (tx) => {
        const [c] = await tx<{ id: string }[]>`select id from credential limit 1`;
        return tx`
          insert into connector (org_id, environment_id, kind, base_url, credential_id)
          values (${orgB}, ${envB}, 'oxidized', 'https://plantado.test', ${c!.id})`;
      }),
    ).rejects.toThrow(/row-level security|violates foreign key/i);
  });

  it("A não consegue gravar VERIFICAÇÃO no conector de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        // `retention_until` vai preenchido de propósito: sem ele a recusa viria
        // do NOT NULL, e o teste passaria sem nunca ter exercitado a RLS — a
        // forma mais silenciosa de um teste de isolamento virar decoração.
        tx`insert into connector_check
             (org_id, environment_id, connector_id, state, duration_ms, correlation_id,
              retention_until)
           values (${orgB}, ${envB}, ${conectorB}, 'indisponivel', 10, 'c-plantado',
                   now() + interval '90 days')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("A não consegue ARQUIVAR o conector de B", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`update connector set status = 'arquivado' where id = ${conectorB}`,
    );
    const [linha] = await h.admin<{ status: string }[]>`
      select status from connector where id = ${conectorB}`;
    // Sem erro e sem efeito: a política recorta o que o UPDATE alcança.
    expect(linha!.status).toBe("ativo");
  });

  it("a credencial precisa ser do MESMO ambiente — imposto pelo banco", async () => {
    const [credB] = await h.admin<{ id: string }[]>`
      select id from credential where org_id = ${orgB}`;
    await expect(
      h.admin`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${orgA}, ${envA}, 'oxidized', 'https://cruzado.test', ${credB!.id})`,
    ).rejects.toThrow(/connector_credencial_do_mesmo_escopo|foreign key/i);
  });

  it("a aplicação não tem DELETE em conector: arquivar preserva o histórico", async () => {
    const [g] = await h.app<{ del: boolean }[]>`
      select has_table_privilege(current_user, 'connector', 'DELETE') as del`;
    expect(g!.del).toBe(false);
  });

  it("`connector_check` é somente-adição para a aplicação", async () => {
    const [g] = await h.app<{ upd: boolean; del: boolean }[]>`
      select has_table_privilege(current_user, 'connector_check', 'UPDATE') as upd,
             has_table_privilege(current_user, 'connector_check', 'DELETE') as del`;
    // Um resultado de verificação descreve um fato que aconteceu.
    expect([g!.upd, g!.del]).toEqual([false, false]);
  });
});
