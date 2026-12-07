import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T113 · Alertas, destino de webhook e estado de entrega (FR-043, ADR-0011).
 *
 * O caso que mais importa é o alerta de ESCOPO DE SISTEMA: uma política de RLS
 * ingênua (`org_id = current_org()`) o esconderia de todo mundo, porque
 * `NULL = <qualquer coisa>` é NULL, nunca verdadeiro. O modo de falha seria
 * "alerta que ninguém vê" — silencioso, e justamente no alerta que mais importa,
 * já que a indisponibilidade da trilha nasce em escopo de sistema.
 */
describe("esquema de alertas e webhooks", () => {
  let h: Harness;
  let orgA: string, envA: string, orgB: string, envB: string;

  const escopo = <T>(org: string, env: string, fn: (tx: Harness["app"]) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true)`;
      await tx`select set_config('app.current_env', ${env}, true)`;
      return fn(tx as unknown as Harness["app"]);
    });

  beforeAll(async () => {
    h = await startHarness();
    // `slug` tem regex no banco: só minúsculas, dígitos e hífen, sem ponto.
    // Um sufixo com Math.random() cru violaria a restrição.
    const sufixo = () => Math.random().toString(36).slice(2, 10);
    const criar = async (rotulo: string) => {
      const [o] = await h.admin<{ id: string }[]>`
        insert into organization (name, slug)
        values (${rotulo}, ${`${rotulo}-${sufixo()}`}) returning id`;
      const [e] = await h.admin<{ id: string }[]>`
        insert into environment (org_id, name, slug, kind)
        values (${o!.id}, 'prod', ${`prod-${sufixo()}`}, 'producao') returning id`;
      return [o!.id, e!.id] as const;
    };
    [orgA, envA] = await criar("t113a");
    [orgB, envB] = await criar("t113b");
  }, 180_000);
  afterAll(async () => {
    await h?.stop();
  });

  const alerta = (org: string | null, env: string | null, extra: Record<string, unknown> = {}) =>
    h.admin<{ id: string }[]>`insert into alert ${h.admin({
      org_id: org, environment_id: env,
      component: "trilha", severity: "critico",
      runbook_ref: "docs/runbooks/trilha-indisponivel.md",
      correlation_id: `c-${Math.random()}`,
      ...extra,
    })} returning id`;

  it("aceita alerta de escopo de sistema, com org e ambiente nulos", async () => {
    const [linha] = await alerta(null, null);
    expect(linha?.id).toBeTruthy();
  });

  it("o alerta de sistema É VISÍVEL sob RLS — não pode sumir para todo mundo", async () => {
    const vistos = await escopo(orgA, envA, (tx) =>
      tx<{ id: string }[]>`select id from alert where org_id is null`);
    expect(vistos.length).toBeGreaterThan(0);
  });

  it("alerta de A não alcança B", async () => {
    await alerta(orgA, envA);
    const vistosB = await escopo(orgB, envB, (tx) =>
      tx<{ org_id: string | null }[]>`select org_id from alert where org_id is not null`);
    expect(vistosB.some((v) => v.org_id === orgA)).toBe(false);
  });

  it("recusa meio escopo: org sem ambiente", async () => {
    await expect(alerta(orgA, null)).rejects.toThrow();
  });

  it("resolvido exige data, e não resolvido não pode ter", async () => {
    await expect(alerta(orgA, envA, { state: "resolvido" })).rejects.toThrow();
    await expect(alerta(orgA, envA, { resolved_at: new Date() })).rejects.toThrow();
  });

  it("pendente de auditoria não pode já ter id de evento na trilha", async () => {
    await expect(
      alerta(orgA, envA, { audit_pending: true, audit_event_id: "01930000-x" }),
    ).rejects.toThrow();
  });

  it.each([
    ["component", { component: "geladeira" }],
    ["severity", { severity: "urgentissimo" }],
    ["state", { state: "meio-resolvido" }],
  ])("recusa %s fora do domínio", async (_r, extra) => {
    await expect(alerta(orgA, envA, extra)).rejects.toThrow();
  });

  it("webhook_endpoint exige HTTPS", async () => {
    const inserir = (url: string) =>
      h.admin`insert into webhook_endpoint (org_id, environment_id, url, secret_ref)
              values (${orgA}, ${envA}, ${url}, 'secret/data/wh/a')`;
    await expect(inserir("http://destino.interno/alertas")).rejects.toThrow();
    await expect(inserir("https://destino.interno/alertas")).resolves.toBeDefined();
  });

  it("webhook_endpoint de A não alcança B", async () => {
    const vistos = await escopo(orgB, envB, (tx) =>
      tx<{ org_id: string }[]>`select org_id from webhook_endpoint`);
    expect(vistos.some((v) => v.org_id === orgA)).toBe(false);
  });

  it("webhook_delivery classifica o erro, e recusa texto livre", async () => {
    const [al] = await alerta(orgA, envA);
    const [ep] = await h.admin<{ id: string }[]>`
      select id from webhook_endpoint where org_id = ${orgA} limit 1`;
    const entrega = (erro: string) =>
      h.admin`insert into webhook_delivery (org_id, environment_id, alert_id, endpoint_id, attempt, state, error_kind)
              values (${orgA}, ${envA}, ${al!.id}, ${ep!.id}, ${Math.floor(Math.random() * 1e6)}, 'falhou', ${erro})`;
    // A mensagem crua de um destino externo pode conter o que ele resolveu
    // ecoar, e isso não entra no nosso banco.
    await expect(entrega("connection reset by peer")).rejects.toThrow();
    await expect(entrega("rede")).resolves.toBeDefined();
  });

  it("nenhuma das três tabelas concede DELETE à aplicação", async () => {
    for (const t of ["alert", "webhook_endpoint", "webhook_delivery"] as const) {
      const [linha] = await h.admin<{ tem: boolean }[]>`
        select has_table_privilege('netops_app', ${t}, 'DELETE') as tem`;
      expect(linha?.tem, `${t} não pode conceder DELETE`).toBe(false);
    }
  });

  it("as três tabelas estão sob RLS forçada", async () => {
    for (const t of ["alert", "webhook_endpoint", "webhook_delivery"] as const) {
      const [linha] = await h.admin<{ relrowsecurity: boolean; relforcerowsecurity: boolean }[]>`
        select relrowsecurity, relforcerowsecurity from pg_class where relname = ${t}`;
      expect(linha?.relrowsecurity, `${t} sem RLS`).toBe(true);
      expect(linha?.relforcerowsecurity, `${t} sem FORCE`).toBe(true);
    }
  });
});
