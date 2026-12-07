import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { verificarConector, FALHAS_PARA_ALERTAR } from "@/lib/connectors/check.js";
import type { ClienteDoWorker } from "@/lib/connectors/worker-client.js";
import type { Ator } from "@/lib/connectors/types.js";

/**
 * T315 · A regra das TRÊS falhas (FR-045).
 *
 * Duas falhas não alertam de propósito: um reinício do lado do cliente ou uma
 * janela curta produzem duas e se resolvem sozinhas. Alertar na primeira criaria
 * ruído, e alerta com ruído é alerta que se aprende a ignorar — o modo de falha
 * que este número existe para evitar.
 *
 * O worker é **injetado**: o que está sob teste aqui é a contagem, o limiar, a
 * desduplicação e o encerramento — não a classificação, que
 * `test_connector_estados_reais.py` prova contra um serviço de verdade.
 */
describe("alerta de conector na terceira falha", () => {
  let h: Harness;
  let org: string, env: string, usuario: string, conector: string, outroConector: string;
  const ator: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };

  /** Cofre falso: a ponte precisa resolver, e o valor nunca sai daqui. */
  let servidorDoCofre: { close: () => void; porta: number };

  const worker = (estado: string): ClienteDoWorker => () =>
    Promise.resolve({
      state: estado,
      durationMs: 42,
      sanitizedError: estado === "disponivel" ? null : "verificação falhou; consulte o runbook",
    });

  const claimFalsa = () => Promise.resolve("claim-de-teste");

  /**
   * Correlação única por verificação. A trilha é SOMENTE-ADIÇÃO — nem o papel
   * administrativo apaga —, então o teste isola pela correlação em vez de
   * limpar entre casos.
   */
  let sequencia = 0;
  let cidDoCaso = "c-0";
  const verificar = (estado: string, alvo = conector) => {
    cidDoCaso = `verificar-${++sequencia}`;
    return verificarConector(h.app, { orgId: org, environmentId: env }, ator, cidDoCaso, alvo,
      claimFalsa, worker(estado));
  };

  beforeAll(async () => {
    h = await startHarness();

    const { createServer } = await import("node:http");
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      // Valor efêmero, gerado na execução — nunca um segredo real (Constitution).
      res.end(JSON.stringify({ data: { data: { token: `efemero-${Date.now()}` } } }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const porta = (srv.address() as { port: number }).port;
    servidorDoCofre = { close: () => srv.close(), porta };
    process.env.BAO_ADDR = `http://127.0.0.1:${porta}`;
    process.env.BAO_TOKEN = "token-de-teste";
    process.env.CONNECTOR_ALLOWLIST = ".cliente.test";

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Alertas', 'alertas') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('alerta@test', 'h') returning id`;
    usuario = u!.id;
    ator.userId = usuario;

    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${org}, ${env}, 'cred', 'api_token', ${`org/${org}/env/${env}/credential/cred`}, ${usuario})
      returning id`;
    const criar = async (url: string) => {
      const [k] = await h.admin<{ id: string }[]>`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${org}, ${env}, 'nautobot', ${url}, ${c!.id}) returning id`;
      return k!.id;
    };
    conector = await criar("https://um.cliente.test");
    outroConector = await criar("https://dois.cliente.test");
  }, 180_000);

  afterAll(async () => {
    servidorDoCofre?.close();
    await h?.stop();
  });

  beforeEach(async () => {
    await h.admin`delete from alert where component = 'conector'`;
    await h.admin`delete from connector_check`;
    await h.admin`update connector set consecutive_failures = 0, last_state = null`;
  });

  const alertasAbertos = (alvo: string) =>
    h.admin<{ id: string; severity: string }[]>`
      select id, severity from alert
       where component = 'conector' and subject_id = ${alvo} and state = 'aberto'`;

  it("a PRIMEIRA e a SEGUNDA falha não alertam", async () => {
    const um = await verificar("indisponivel");
    const dois = await verificar("indisponivel");
    expect(um).toMatchObject({ falhasConsecutivas: 1, alertaAberto: false });
    expect(dois).toMatchObject({ falhasConsecutivas: 2, alertaAberto: false });
    expect(await alertasAbertos(conector)).toHaveLength(0);
  });

  it("a TERCEIRA alerta", async () => {
    await verificar("indisponivel");
    await verificar("indisponivel");
    const tres = await verificar("indisponivel");
    expect(tres).toMatchObject({ falhasConsecutivas: FALHAS_PARA_ALERTAR, alertaAberto: true });
    expect(await alertasAbertos(conector)).toHaveLength(1);
  });

  it("a QUARTA não abre um segundo alerta", async () => {
    for (let i = 0; i < 4; i++) await verificar("indisponivel");
    // A desduplicação existe para que um conector que oscila gere UM alerta que
    // muda de estado, não um por oscilação.
    expect(await alertasAbertos(conector)).toHaveLength(1);
  });

  it("uma verificação BOA no meio zera o contador", async () => {
    await verificar("indisponivel");
    await verificar("indisponivel");
    const bom = await verificar("disponivel");
    expect(bom).toMatchObject({ falhasConsecutivas: 0 });
    const quarta = await verificar("indisponivel");
    // Sem zerar, esta seria a "terceira" e alertaria por um conector que voltou
    // a funcionar no meio do caminho.
    expect(quarta).toMatchObject({ falhasConsecutivas: 1, alertaAberto: false });
  });

  it("a primeira verificação boa ENCERRA o alerta aberto", async () => {
    for (let i = 0; i < 3; i++) await verificar("indisponivel");
    expect(await alertasAbertos(conector)).toHaveLength(1);

    const bom = await verificar("disponivel");
    expect(bom).toMatchObject({ alertaResolvido: true });
    expect(await alertasAbertos(conector)).toHaveLength(0);
    const [resolvido] = await h.admin<{ resolved_at: Date | null }[]>`
      select resolved_at from alert where component = 'conector' and subject_id = ${conector}`;
    expect(resolvido!.resolved_at).not.toBeNull();
  });

  it("DOIS conectores em falha geram DOIS alertas, não um", async () => {
    for (let i = 0; i < 3; i++) await verificar("indisponivel", conector);
    for (let i = 0; i < 3; i++) await verificar("indisponivel", outroConector);
    // Sem `subject_id` (0022), o segundo colapsaria no alerta do primeiro e
    // ficaria invisível — o operador concluiria que apenas um está fora.
    expect(await alertasAbertos(conector)).toHaveLength(1);
    expect(await alertasAbertos(outroConector)).toHaveLength(1);
  });

  it("`erro_tls` alerta como CRÍTICO; indisponibilidade como atenção", async () => {
    for (let i = 0; i < 3; i++) await verificar("erro_tls");
    const [tls] = await alertasAbertos(conector);
    expect(tls!.severity).toBe("critico");

    await h.admin`delete from alert where component = 'conector'`;
    await h.admin`update connector set consecutive_failures = 0`;
    for (let i = 0; i < 3; i++) await verificar("indisponivel", outroConector);
    const [rede] = await alertasAbertos(outroConector);
    expect(rede!.severity).toBe("atencao");
  });

  it("cada verificação grava UM resultado e UM evento, sem segredo", async () => {
    await verificar("disponivel");
    const resultados = await h.admin<{ state: string }[]>`
      select state from connector_check where correlation_id = ${cidDoCaso}`;
    expect(resultados).toHaveLength(1);

    const eventos = await h.admin<{ action: string; params_masked: Record<string, unknown> }[]>`
      select action, params_masked from audit_log
       where action in ('connector.check', 'connector.secret_access')
         and correlation_id = ${cidDoCaso}
       order by action`;
    // Uma verificação = um acesso ao segredo + um resultado. Os dois registrados.
    expect(eventos.map((e) => e.action)).toEqual(["connector.check", "connector.secret_access"]);
    const texto = JSON.stringify(eventos);
    expect(texto).not.toMatch(/efemero-/);
    expect(texto).not.toContain("vault_path");
  });

  it("resultado e evento entram na MESMA transação", async () => {
    // A trilha bloqueada faz a verificação inteira reverter: um resultado sem
    // registro não prova que alguém verificou (FR-047).
    await h.owner`revoke insert on audit_log from netops_app`;
    try {
      await expect(verificar("disponivel")).rejects.toThrow();
      const resultados = await h.admin`
        select 1 from connector_check where correlation_id = ${cidDoCaso}`;
      expect(resultados).toHaveLength(0);
    } finally {
      await h.owner`grant insert on audit_log to netops_app`;
    }
  });
});
