import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { entregarAlerta } from "@/lib/alerting/webhook.js";
import type { AssinadorWebhook } from "@/lib/alerting/signer.js";

/**
 * T154 · Entrega por webhook: backoff, timeout, estado consultável e desistência
 * (FR-043, ADR-0011).
 *
 * O que este arquivo protege acima de tudo: **desistir não apaga o alerta**.
 * Quem investiga um alerta perdido precisa distinguir "não houve alerta" de
 * "houve e não chegou" — e as duas pedem ações diferentes.
 *
 * O destino é um dublê: um receptor de verdade traria a rede de terceiro para
 * dentro do gate, e o que se prova aqui é o comportamento da NOSSA entrega
 * diante de cada desfecho, não a saúde de um servidor alheio.
 */
describe("entrega de alerta por webhook", () => {
  let h: Harness;
  let org: string, env: string, endpoint: string;

  const ALLOWLIST = ["destino.cliente.test"];
  const assinador: AssinadorWebhook = {
    assinar: () => Promise.resolve("v1=assinatura-de-teste"),
  };

  const criarAlerta = async (escopoSistema = false) => {
    const [a] = await h.admin<{ id: string }[]>`
      insert into alert
        (org_id, environment_id, component, severity, runbook_ref, correlation_id)
      values (${escopoSistema ? null : org}, ${escopoSistema ? null : env},
              'trilha', 'critico', 'docs/runbooks/trilha-indisponivel.md',
              ${`c-${Math.random()}`})
      returning id`;
    return a!.id;
  };

  const entregar = (alertaId: string, fetchImpl: typeof fetch) =>
    h.admin.begin((tx) =>
      entregarAlerta(tx, alertaId, { assinador, fetchImpl, allowlist: ALLOWLIST }),
    );

  // Corpo `null` e não `""`: 204 e 304 não admitem corpo, e `new Response("", …)`
  // lança — a exceção cairia no caminho de erro da entrega e o teste provaria o
  // contrário do que pretende.
  const respondeCom = (status: number): typeof fetch => () =>
    Promise.resolve(new Response(null, { status }));
  const falhaCom = (erro: Error): typeof fetch => () => Promise.reject(erro);

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('webhook', 'webhook') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [w] = await h.admin<{ id: string }[]>`
      insert into webhook_endpoint (org_id, environment_id, url, secret_ref, max_attempts)
      values (${org}, ${env}, 'https://destino.cliente.test/hook', 'org-webhook-prod', 3)
      returning id`;
    endpoint = w!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("entrega bem-sucedida grava o estado `entregue`", async () => {
    const id = await criarAlerta();
    const r = await entregar(id, respondeCom(204));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      endpointId: endpoint, tentativa: 1, estado: "entregue", httpStatus: 204, erro: null,
    });

    const [linha] = await h.admin<{ state: string; http_status: number }[]>`
      select state, http_status from webhook_delivery where alert_id = ${id}`;
    expect(linha!.state).toBe("entregue");
  });

  it("a assinatura vai no cabeçalho, e o corpo é o assinado", async () => {
    const id = await criarAlerta();
    let visto: { headers?: Headers; body?: string } = {};
    const espiao = ((_url: string, init: RequestInit) => {
      // `body` é sempre a string que a entrega serializou; tipar como `string`
      // evita um `String(objeto)` que produziria "[object Object]" em silêncio.
      visto = { headers: new Headers(init.headers), body: init.body as string };
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as unknown as typeof fetch;

    await entregar(id, espiao);
    expect(visto.headers!.get("x-netops-signature")).toBe("v1=assinatura-de-teste");
    // Metadado apenas: nada do conteúdo do alerta além do declarado.
    expect(JSON.parse(visto.body!)).toMatchObject({ component: "trilha", severity: "critico" });
  });

  it("falha de rede agenda a próxima tentativa com backoff", async () => {
    const id = await criarAlerta();
    const r = await entregar(id, falhaCom(new Error("connect ECONNREFUSED")));
    expect(r[0]).toMatchObject({ estado: "falhou", erro: "rede", tentativa: 1 });

    const [linha] = await h.admin<{ next_attempt_at: Date | null; espera_ms: number }[]>`
      select next_attempt_at,
             extract(milliseconds from (next_attempt_at - now()))::int as espera_ms
        from webhook_delivery where alert_id = ${id} and attempt = 1`;
    expect(linha!.next_attempt_at).not.toBeNull();
    // 1 s na primeira tentativa (ADR-0011).
    expect(linha!.espera_ms).toBeGreaterThan(500);
  });

  it("timeout é categoria própria, não `rede`", async () => {
    const id = await criarAlerta();
    const abort = new Error("aborted"); abort.name = "AbortError";
    const r = await entregar(id, falhaCom(abort));
    expect(r[0]!.erro).toBe("timeout");
  });

  it("a mensagem crua do destino não chega ao banco", async () => {
    const id = await criarAlerta();
    await entregar(id, falhaCom(new Error("upstream: cliente=ACME token=abc123")));
    const [linha] = await h.admin<{ error_kind: string }[]>`
      select error_kind from webhook_delivery where alert_id = ${id}`;
    expect(["timeout", "rede", "tls", "recusado"]).toContain(linha!.error_kind);
    const tudo = await h.admin<{ n: string }[]>`
      select count(*)::text as n from webhook_delivery where error_kind like '%ACME%'`;
    expect(tudo[0]!.n).toBe("0");
  });

  it("depois do teto de tentativas, DESISTE — e o alerta permanece", async () => {
    const id = await criarAlerta();
    const falha = falhaCom(new Error("connect ECONNREFUSED"));
    await entregar(id, falha);          // 1
    await entregar(id, falha);          // 2
    const r = await entregar(id, falha); // 3 = max_attempts
    expect(r[0]).toMatchObject({ estado: "desistiu", tentativa: 3 });

    // O ponto: o alerta continua lá.
    const [alerta] = await h.admin<{ state: string }[]>`select state from alert where id = ${id}`;
    expect(alerta!.state).toBe("aberto");
  });

  it("passado o teto, novas chamadas não tentam de novo", async () => {
    const id = await criarAlerta();
    const falha = falhaCom(new Error("ECONNREFUSED"));
    for (let i = 0; i < 3; i += 1) await entregar(id, falha);

    let chamou = false;
    const espiao = (() => { chamou = true; return Promise.resolve(new Response(null)); }) as unknown as typeof fetch;
    const r = await entregar(id, espiao);
    expect(chamou).toBe(false);
    expect(r[0]!.estado).toBe("desistiu");
  });

  it("o estado de entrega é consultável por tentativa", async () => {
    const id = await criarAlerta();
    await entregar(id, falhaCom(new Error("ECONNREFUSED")));
    await entregar(id, respondeCom(200));

    const linhas = await h.admin<{ attempt: number; state: string }[]>`
      select attempt, state from webhook_delivery where alert_id = ${id} order by attempt`;
    // As tentativas anteriores contam a história; a última responde "chegou?".
    expect(linhas.map((l) => l.state)).toEqual(["falhou", "entregue"]);
  });

  it("resposta 5xx é falha, e conta como tentativa", async () => {
    const id = await criarAlerta();
    const r = await entregar(id, respondeCom(503));
    expect(r[0]).toMatchObject({ estado: "falhou", httpStatus: 503, erro: "recusado" });
  });

  it("destino que saiu da allowlist deixa de receber — falha fechada", async () => {
    const id = await criarAlerta();
    const r = await h.admin.begin((tx) =>
      entregarAlerta(tx, id, { assinador, fetchImpl: respondeCom(200), allowlist: [] }),
    );
    expect(r[0]).toMatchObject({ estado: "desistiu", motivo: "allowlist_vazia" });
  });

  it("sem assinatura, NÃO envia", async () => {
    const id = await criarAlerta();
    let chamou = false;
    const espiao = (() => { chamou = true; return Promise.resolve(new Response(null)); }) as unknown as typeof fetch;
    const r = await h.admin.begin((tx) =>
      entregarAlerta(tx, id, {
        assinador: { assinar: () => Promise.reject(new Error("cofre fora")) },
        fetchImpl: espiao, allowlist: ALLOWLIST,
      }),
    );
    // Um alerta sem assinatura é indistinguível de um forjado.
    expect(chamou).toBe(false);
    expect(r[0]).toMatchObject({ estado: "falhou", motivo: "assinatura_indisponivel" });
  });

  it("endpoint desativado não recebe", async () => {
    await h.admin`update webhook_endpoint set status = 'desativado' where id = ${endpoint}`;
    try {
      const id = await criarAlerta();
      expect(await entregar(id, respondeCom(200))).toEqual([]);
    } finally {
      await h.admin`update webhook_endpoint set status = 'ativo' where id = ${endpoint}`;
    }
  });
});
