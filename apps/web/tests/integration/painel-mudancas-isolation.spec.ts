import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { lerPainelOperacional } from "../../lib/ops/painel.js";

/**
 * Fase 4 · contagem de mudanças no painel (snapshot 24h e janela de 7 dias).
 *
 * A contagem nova lê `ops_event` sob a RLS do par organização+ambiente.
 * Sem este teste, um filtro esquecido somaria a mudança da outra organização
 * no KPI e em Relatórios sem devolver a linha — o vazamento que a constituição
 * manda provar por contagem.
 */
describe("isolamento das mudanças do painel (7 dias)", () => {
  let h: Harness;
  let orgA: string, envA1: string, envA2: string, eventoA1: string;
  let orgB: string, envB: string, eventoB: string;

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
      insert into app_user (login, password_hash) values (${`ops@${nome}.test`}, 'h') returning id`;
    return { org: o!.id, env: e!.id, user: u!.id };
  };

  const registrarMudanca = async (org: string, env: string, user: string, summary: string) => {
    const [row] = await h.admin<{ id: string }[]>`
      insert into ops_event (
        org_id, environment_id, kind, severity, summary, source, created_by, occurred_at
      ) values (
        ${org}, ${env}, 'mudanca', 'info', ${summary}, 'teste', ${user}, now()
      ) returning id`;
    return row!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    const a = await criarPar("painel-muda");
    const [envExtra] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug)
      values (${a.org}, 'lab', 'lab') returning id`;
    const b = await criarPar("painel-mudb");
    orgA = a.org;
    envA1 = a.env;
    envA2 = envExtra!.id;
    orgB = b.org;
    envB = b.env;
    eventoA1 = await registrarMudanca(orgA, envA1, a.user, "mudanca do ambiente A1");
    await registrarMudanca(orgA, envA2, a.user, "mudanca do ambiente A2");
    eventoB = await registrarMudanca(orgB, envB, b.user, "mudanca da organizacao B");
  }, 180_000);

  afterAll(async () => {
    await h?.stop();
  });

  it("por identificador direto: A1 não alcança a mudança de B", async () => {
    const linhas = await comEscopo(orgA, envA1, (tx) =>
      tx<{ id: string }[]>`select id from ops_event where id = ${eventoB}`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("a contagem de 7 dias do painel não inclui outro ambiente nem outra organização", async () => {
    const painel = await comEscopo(orgA, envA1, (tx) => lerPainelOperacional(tx));
    expect(painel.mudancas7d).toBe(1);
    expect(painel.mudancas24h).toBe(1);
    expect(painel.eventosRecentes.map((e) => e.id)).toEqual([eventoA1]);
  });

  it("o outro ambiente da mesma organização vê só a própria mudança", async () => {
    const painel = await comEscopo(orgA, envA2, (tx) => lerPainelOperacional(tx));
    expect(painel.mudancas7d).toBe(1);
    expect(painel.eventosRecentes.map((e) => e.summary)).toEqual(["mudanca do ambiente A2"]);
  });

  it("a organização B conta só a própria mudança", async () => {
    const painel = await comEscopo(orgB, envB, (tx) => lerPainelOperacional(tx));
    expect(painel.mudancas7d).toBe(1);
    expect(painel.eventosRecentes.map((e) => e.id)).toEqual([eventoB]);
  });
});
