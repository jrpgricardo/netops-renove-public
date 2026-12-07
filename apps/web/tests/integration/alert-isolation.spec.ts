import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { entregarAlerta } from "@/lib/alerting/webhook.js";
import type { AssinadorWebhook } from "@/lib/alerting/signer.js";

/**
 * T155 · Isolamento de alerta entre organizações (FR-043, SR-005, ADR-0011).
 *
 * Duas garantias, e a segunda é a que se esquece:
 *
 *   1. O alerta da organização A não alcança o endpoint da B.
 *   2. O alerta de escopo de SISTEMA não sai por webhook de tenant nenhum —
 *      entregá-lo ao endpoint de um cliente contaria a ele sobre a
 *      infraestrutura que serve os outros.
 *
 * A primeira é da política do banco, não de um `where` na aplicação: filtro
 * esquecido devolve conjunto vazio, nunca dado alheio. A segunda é do código de
 * entrega, e por isso é exercitada aqui contra o banco real.
 */
describe("isolamento de alerta entre organizações", () => {
  let h: Harness;
  let orgA: string, envA: string, endpointA: string;
  let orgB: string, envB: string, endpointB: string;

  const ALLOWLIST = ["a.cliente.test", "b.cliente.test"];
  const assinador: AssinadorWebhook = { assinar: () => Promise.resolve("v1=x") };

  let destinos: string[] = [];
  const registraDestino: typeof fetch = ((url: string) => {
    destinos.push(String(url));
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as unknown as typeof fetch;

  const comEscopo = <T>(org: string, env: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const criarPar = async (nome: string, host: string) => {
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values (${nome}, ${nome}) returning id`;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${o!.id}, 'prod', 'prod') returning id`;
    const [w] = await h.admin<{ id: string }[]>`
      insert into webhook_endpoint (org_id, environment_id, url, secret_ref)
      values (${o!.id}, ${e!.id}, ${`https://${host}/hook`}, ${`${nome}-prod`})
      returning id`;
    return { org: o!.id, env: e!.id, endpoint: w!.id };
  };

  const alerta = async (org: string | null, env: string | null) => {
    const [a] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, runbook_ref, correlation_id)
      values (${org}, ${env}, 'trilha', 'critico', 'r', ${`c-${Math.random()}`})
      returning id`;
    return a!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    ({ org: orgA, env: envA, endpoint: endpointA } = await criarPar("orga", "a.cliente.test"));
    ({ org: orgB, env: envB, endpoint: endpointB } = await criarPar("orgb", "b.cliente.test"));
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("o alerta de A sai apenas pelo endpoint de A", async () => {
    destinos = [];
    const id = await alerta(orgA, envA);
    const r = await h.admin.begin((tx) =>
      entregarAlerta(tx, id, { assinador, fetchImpl: registraDestino, allowlist: ALLOWLIST }),
    );
    expect(r).toHaveLength(1);
    expect(r[0]!.endpointId).toBe(endpointA);
    expect(destinos).toEqual(["https://a.cliente.test/hook"]);
    // O endpoint de B não foi tocado.
    expect(destinos.some((d) => d.includes("b.cliente.test"))).toBe(false);
  });

  it("alerta de escopo de SISTEMA não sai por webhook nenhum", async () => {
    destinos = [];
    const id = await alerta(null, null);
    const r = await h.admin.begin((tx) =>
      entregarAlerta(tx, id, { assinador, fetchImpl: registraDestino, allowlist: ALLOWLIST }),
    );
    // Ele aparece no painel administrativo; não sai para cliente nenhum.
    expect(r).toEqual([]);
    expect(destinos).toEqual([]);
  });

  it("nenhuma entrega foi gravada para o alerta de sistema", async () => {
    const [linha] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from webhook_delivery d
        join alert a on a.id = d.alert_id
       where a.org_id is null`;
    expect(linha!.n).toBe("0");
  });

  it("a organização A não enxerga o endpoint de B", async () => {
    const vistos = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from webhook_endpoint`,
    );
    expect(vistos.map((v) => v.id)).toEqual([endpointA]);
    expect(vistos.map((v) => v.id)).not.toContain(endpointB);
  });

  it("a organização A não enxerga o alerta de B", async () => {
    const idB = await alerta(orgB, envB);
    const vistos = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from alert`,
    );
    expect(vistos.map((v) => v.id)).not.toContain(idB);
  });

  it("A enxerga o alerta de SISTEMA — um alerta que ninguém vê não alerta ninguém", async () => {
    const idSistema = await alerta(null, null);
    const vistos = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from alert where org_id is null`,
    );
    // Decisão explícita da política de 0013, diferente da trilha: aqui a
    // visibilidade é a função.
    expect(vistos.map((v) => v.id)).toContain(idSistema);
  });

  it("A não consegue cadastrar endpoint no par de B", async () => {
    await expect(
      comEscopo(orgA, envA, (tx) =>
        tx`insert into webhook_endpoint (org_id, environment_id, url, secret_ref)
           values (${orgB}, ${envB}, 'https://b.cliente.test/roubado', 'x')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("A não consegue ler a entrega feita ao endpoint de B", async () => {
    const idB = await alerta(orgB, envB);
    await h.admin.begin((tx) =>
      entregarAlerta(tx, idB, { assinador, fetchImpl: registraDestino, allowlist: ALLOWLIST }),
    );
    const vistas = await comEscopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from webhook_delivery`,
    );
    const daB = await h.admin<{ id: string }[]>`
      select id from webhook_delivery where alert_id = ${idB}`;
    expect(daB.length).toBeGreaterThan(0);
    expect(vistas.map((v) => v.id)).not.toContain(daB[0]!.id);
  });
});
