import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T202 · Isolamento da janela de manutenção (B-014, FR-004, SR-001).
 *
 * Escrito ANTES da implementação, e é o teste mais importante do bloco. Uma
 * janela mal isolada **apaga indisponibilidade da métrica de outro tenant** —
 * a organização A declararia manutenção e a meta da B melhoraria sozinha, sem
 * que ninguém entendesse por quê. Errar aqui é mentir sobre o número que mede a
 * plataforma.
 *
 * Quatro superfícies, porque uma política pode estar certa numa e errada na
 * outra: identificador direto, listagem, contagem e o CÁLCULO — que é o
 * consumidor real.
 */
describe("isolamento da janela de manutenção", () => {
  let h: Harness;
  let orgA: string, envA: string, janelaA: string;
  let orgB: string, envB: string, janelaB: string;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  /**
   * Cada organização declara com um usuário PRÓPRIO. É o que torna as duas
   * janelas distinguíveis no cálculo: sem isso, as duas voltariam iguais e o
   * caso passaria mesmo se a política estivesse desligada.
   */
  const criarPar = async (nome: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values (${`admin@${nome}.test`}, 'h')
      returning id`;
    const [j] = await h.admin<{ id: string }[]>`
      insert into maintenance_window
        (org_id, environment_id, starts_at, ends_at, declared_at, declared_by, reason)
      values (${o!.id}, ${e!.id},
              now() + interval '1 hour', now() + interval '2 hours', now(), ${u!.id},
              ${`janela ${nome}`})
      returning id`;
    return { org: o!.id, env: e!.id, janela: j!.id };
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, janela: janelaA } = await criarPar("orga"));
    ({ org: orgB, env: envB, janela: janelaB } = await criarPar("orgb"));
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("por IDENTIFICADOR DIRETO: A não alcança a janela de B", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from maintenance_window where id = ${janelaB}`,
    );
    // Conjunto vazio, e não erro: filtro esquecido devolve vazio, nunca dado alheio.
    expect(linhas).toHaveLength(0);
  });

  it("por LISTAGEM: A vê só a própria", async () => {
    const linhas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from maintenance_window`,
    );
    expect(linhas.map((l) => l.id)).toEqual([janelaA]);
  });

  it("por CONTAGEM: a agregação não vaza a existência da janela alheia", async () => {
    const [linha] = await comEscopo(orgA, envA, (tx) =>
      tx<{ n: string }[]>`select count(*)::text as n from maintenance_window`,
    );
    // Contagem é o vazamento que passa despercebido: não devolve o dado, mas
    // conta que ele existe.
    expect(linha!.n).toBe("1");
  });

  it("A não consegue DECLARAR janela no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into maintenance_window
             (org_id, environment_id, starts_at, ends_at, declared_at, reason)
           values (${orgB}, ${envB}, now() + interval '1 hour', now() + interval '2 hours',
                   now(), 'janela plantada')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("A não consegue EXCLUIR a janela de B", async () => {
    await comEscopo(orgA, envA, (tx) =>
      tx`delete from maintenance_window where id = ${janelaB}`,
    );
    // Sem erro e sem efeito: a política recorta o que o DELETE alcança. O que
    // importa é a linha continuar lá.
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from maintenance_window where id = ${janelaB}`;
    expect(linha!.n).toBe("1");
  });

  it("a janela de A não entra no CÁLCULO de B — a superfície que realmente importa", async () => {
    const { janelasDoPeriodo } = await import("@/lib/observability/maintenance.js");
    const periodo = { de: new Date(Date.now() - 86_400_000), ate: new Date(Date.now() + 86_400_000) };

    const daA = await comEscopo(orgA, envA, (tx) => janelasDoPeriodo(tx, periodo));
    const daB = await comEscopo(orgB, envB, (tx) => janelasDoPeriodo(tx, periodo));

    expect(daA).toHaveLength(1);
    expect(daB).toHaveLength(1);
    // O responsável distingue as duas: se o cálculo de B recebesse a janela de
    // A, a meta de B melhoraria por uma decisão que não é dela.
    expect(daA[0]!.responsavel).toBe("admin@orga.test");
    expect(daB[0]!.responsavel).toBe("admin@orgb.test");
  });

  it("o papel da aplicação NÃO tem UPDATE: corrigir janela é excluir e declarar", async () => {
    const [g] = await h.app<{ upd: boolean }[]>`
      select has_table_privilege(current_user, 'maintenance_window', 'UPDATE') as upd`;
    // Alterar apagaria o `declared_at` que prova a declaração prévia.
    expect(g!.upd).toBe(false);
  });

  it("o par é obrigatório: não existe janela de escopo de sistema", async () => {
    await expect(
      h.admin`
        insert into maintenance_window
          (org_id, environment_id, starts_at, ends_at, declared_at, reason)
        values (null, null, now() + interval '1 hour', now() + interval '2 hours', now(), 'x')`,
    ).rejects.toThrow(/null value|not-null/i);
  });
});
