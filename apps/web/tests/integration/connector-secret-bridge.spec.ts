import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { resolverSegredoParaVerificacao } from "@/lib/connectors/secret-bridge.js";
import type { Ator } from "@/lib/connectors/types.js";

/**
 * T314 · A EXCEÇÃO, sob prova (ADR-0016, SR-015, Constitution Princípio I).
 *
 * Este arquivo existe porque a mitigação da exceção **não é a boa intenção de
 * quem escreve o código**. É o caminho ser único, guardado por seis validações e
 * auditado em toda invocação — e cada uma dessas três propriedades precisa de um
 * teste que reprove quando ela deixar de valer.
 *
 * O teste do **chamador único** é o mais importante do arquivo. Um guarda que
 * falha é um defeito; um segundo chamador é a exceção deixando de ser exceção.
 */
describe("ponte de segredo do conector", () => {
  let h: Harness;
  let org: string, env: string, envB: string, usuario: string;
  let credencial: string, credencialDeOutroAmbiente: string, credencialRevogada: string;
  let conector: string, conectorArquivado: string, conectorForaDaAllowlist: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  const engenheiro: Ator = { userId: "", principal: { role: "engenheiro", unitRestriction: [] } };
  const gestor: Ator = { userId: "", principal: { role: "gestor", unitRestriction: [] } };

  beforeAll(async () => {
    h = await startHarness();

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Ponte', 'ponte') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
    const [e2] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'lab', 'lab') returning id`;
    envB = e2!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash) values ('ponte@test', 'h') returning id`;
    usuario = u!.id;
    engenheiro.userId = usuario;
    gestor.userId = usuario;

    const criarCredencial = async (alias: string, ambiente: string, status = "ativa") => {
      const [c] = await h.admin<{ id: string }[]>`
        insert into credential
          (org_id, environment_id, alias, auth_method, vault_path, owner_user_id, status)
        values (${org}, ${ambiente}, ${alias}, 'api_token',
                ${`org/${org}/env/${ambiente}/credential/${alias}`}, ${usuario}, ${status})
        returning id`;
      return c!.id;
    };
    credencial = await criarCredencial("boa", env);
    credencialRevogada = await criarCredencial("revogada", env, "revogada");
    credencialDeOutroAmbiente = await criarCredencial("outra", envB);

    const criarConector = async (url: string, cred: string, status = "ativo") => {
      const [k] = await h.admin<{ id: string }[]>`
        insert into connector (org_id, environment_id, kind, base_url, credential_id, status)
        values (${org}, ${env}, 'nautobot', ${url}, ${cred}, ${status}) returning id`;
      return k!.id;
    };
    conector = await criarConector("https://nautobot.cliente.test", credencial);
    conectorArquivado = await criarConector("https://velho.cliente.test", credencial, "arquivado");
    conectorForaDaAllowlist = await criarConector("https://nautobot.atacante.net", credencial);
  }, 180_000);

  afterAll(async () => { await h?.stop(); });

  beforeEach(() => {
    // Allowlist da INSTALAÇÃO. Falha fechada: sem ela, nenhum destino passa.
    process.env.CONNECTOR_ALLOWLIST = ".cliente.test";
    // Sem cofre alcançável: os testes abaixo param nos guardas, ANTES da
    // resolução. Se algum passasse do sexto guarda, falharia aqui — e é
    // exatamente esse o sinal que se quer.
    delete process.env.BAO_ADDR;
    delete process.env.BAO_TOKEN;
  });

  /**
   * Correlação única por chamada. A trilha é SOMENTE-ADIÇÃO — nem o papel
   * administrativo apaga —, então o teste não limpa entre casos: ele isola pela
   * correlação, que é como uma investigação real também faz.
   */
  let sequencia = 0;
  const negar = async (ator: Ator, alvo: string, motivo: string) => {
    const cid = `negar-${++sequencia}`;
    // A ponte DEVOLVE a recusa. Se ela lançasse, o rollback levaria junto o
    // evento da negativa — e o teste de auditoria abaixo é quem provou isso.
    const desfecho = await comEscopo((tx) =>
      resolverSegredoParaVerificacao(tx, { orgId: org, environmentId: env }, ator, cid, alvo),
    );
    expect(desfecho).toEqual({ ok: false, motivo });
    return cid;
  };

  // ------------------------------------------------------------ os seis guardas

  it("GUARDA 1 — RBAC: quem só lê não resolve segredo", async () => {
    // `gestor` tem `connector.read` e NÃO tem `connector.check`. A separação é a
    // razão de as duas permissões existirem: acompanhar não é consumir a
    // credencial e alcançar a rede do cliente.
    await negar(gestor, conector, "sem_permissao");
  });

  it("GUARDA 2 e 3 — tenant e ambiente: conector de outro par não existe aqui", async () => {
    const [outro] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Alheia', 'alheia') returning id`;
    const [amb] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outro!.id}, 'prod', 'prod') returning id`;
    const [cred] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, owner_user_id)
      values (${outro!.id}, ${amb!.id}, 'cred-x', 'api_token', 'p/x', ${usuario}) returning id`;
    const [alheio] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${outro!.id}, ${amb!.id}, 'nautobot', 'https://alheio.cliente.test', ${cred!.id})
      returning id`;
    // A RLS recorta antes de qualquer verificação: some, não é recusado.
    await negar(engenheiro, alheio!.id, "conector_inexistente");
  });

  it("GUARDA 4 — conector arquivado não resolve", async () => {
    await negar(engenheiro, conectorArquivado, "conector_arquivado");
  });

  it("GUARDA 5 — credencial revogada não resolve", async () => {
    const [k] = await h.admin<{ id: string }[]>`
      insert into connector (org_id, environment_id, kind, base_url, credential_id)
      values (${org}, ${env}, 'oxidized', 'https://ox.cliente.test', ${credencialRevogada})
      returning id`;
    await negar(engenheiro, k!.id, "credencial_revogada");
  });

  it("GUARDA 5 — o BANCO recusa credencial de outro ambiente antes da ponte", async () => {
    // A chave estrangeira composta (0021) impede a associação errada na
    // gravação. A ponte tem a segunda tranca; esta é a primeira, e ela é do
    // banco — vale para script administrativo e migração futura.
    await expect(
      h.admin`
        insert into connector (org_id, environment_id, kind, base_url, credential_id)
        values (${org}, ${env}, 'nautobot', 'https://x.cliente.test', ${credencialDeOutroAmbiente})`,
    ).rejects.toThrow();
  });

  it("GUARDA 6 — destino fora da allowlist não resolve", async () => {
    await negar(engenheiro, conectorForaDaAllowlist, "destino_nao_autorizado");
  });

  it("GUARDA 6 — allowlist VAZIA recusa tudo (falha fechada)", async () => {
    process.env.CONNECTOR_ALLOWLIST = "";
    await negar(engenheiro, conector, "destino_nao_autorizado");
  });

  it("a ordem importa: o destino é validado ANTES de o segredo ser lido", async () => {
    // Sem cofre configurado, passar do sexto guarda produziria
    // `cofre_indisponivel`. Receber `destino_nao_autorizado` prova que a
    // execução parou antes — validar o destino depois de já ter o valor em
    // memória seria tê-lo lido para descobrir que não deveria.
    await negar(engenheiro, conectorForaDaAllowlist, "destino_nao_autorizado");
  });

  // ------------------------------------------------------------ auditoria

  it("TODA negativa vira evento e SOBREVIVE à recusa", async () => {
    const cid = await negar(gestor, conector, "sem_permissao");

    const eventos = await h.admin<{ outcome: string; params_masked: Record<string, unknown> }[]>`
      select outcome, params_masked from audit_log
       where action = 'connector.secret_access' and correlation_id = ${cid}`;
    // A negativa é evento de segurança: lançar sem gravar levaria o registro
    // junto no rollback, e a investigação não teria como saber que alguém tentou.
    expect(eventos).toHaveLength(1);
    expect(eventos[0]!.outcome).toBe("negado");
  });

  it("o evento NÃO carrega valor, token nem caminho do cofre", async () => {
    const cid = await negar(engenheiro, conectorForaDaAllowlist, "destino_nao_autorizado");

    const [ev] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'connector.secret_access' and correlation_id = ${cid}`;
    expect(ev).toBeDefined();
    const texto = JSON.stringify(ev!.params_masked);
    // Lista de PERMISSÃO por ação: campo não declarado não chega à trilha.
    for (const proibido of ["vault_path", "secret", "token", "value", "valor"]) {
      expect(texto).not.toContain(proibido);
    }
    expect(Object.keys(ev!.params_masked).sort()).toEqual(["connector_id", "purpose"]);
  });

  // ------------------------------------------------------------ o cofre

  /** Sobe um cofre falso que responde o que o caso precisa. Nunca um valor real. */
  const comCofre = async <T>(
    responder: (url: string) => { status: number; corpo: string },
    fn: () => Promise<T>,
  ): Promise<T> => {
    const { createServer } = await import("node:http");
    const srv = createServer((req, res) => {
      const r = responder(req.url ?? "");
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(r.corpo);
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const porta = (srv.address() as { port: number }).port;
    process.env.BAO_ADDR = `http://127.0.0.1:${porta}`;
    process.env.BAO_TOKEN = "token-de-teste";
    try {
      return await fn();
    } finally {
      srv.close();
      delete process.env.BAO_ADDR;
      delete process.env.BAO_TOKEN;
    }
  };

  const resolver = () =>
    comEscopo((tx) =>
      resolverSegredoParaVerificacao(
        tx, { orgId: org, environmentId: env }, engenheiro, `cofre-${++sequencia}`, conector,
      ),
    );

  it("sem cofre configurado, recusa — e a negativa fica na trilha", async () => {
    // Chegou até o sétimo passo: os seis guardas passaram. O que falta é o
    // cofre, e isso é recusa devolvida, não exceção — senão o rollback levaria
    // o registro junto.
    const desfecho = await resolver();
    expect(desfecho).toEqual({ ok: false, motivo: "cofre_indisponivel" });
  });

  it("cofre que responde 404 vira `segredo_inexistente`", async () => {
    const desfecho = await comCofre(() => ({ status: 404, corpo: "{}" }), resolver);
    expect(desfecho).toEqual({ ok: false, motivo: "segredo_inexistente" });
  });

  it("cofre que responde erro vira `cofre_indisponivel`", async () => {
    const desfecho = await comCofre(() => ({ status: 503, corpo: "{}" }), resolver);
    expect(desfecho).toEqual({ ok: false, motivo: "cofre_indisponivel" });
  });

  it("segredo vazio ou ausente é `segredo_inexistente`, nunca string vazia", async () => {
    // Resolver "" e mandar ao worker produziria `falha_autenticacao` — o
    // operador rotacionaria uma credencial que na verdade não está no cofre.
    const desfecho = await comCofre(
      () => ({ status: 200, corpo: JSON.stringify({ data: { data: {} } }) }),
      resolver,
    );
    expect(desfecho).toEqual({ ok: false, motivo: "segredo_inexistente" });
  });

  it("caminho feliz: resolve, e a invocação vira evento sanitizado", async () => {
    const cid = `cofre-feliz-${Date.now()}`;
    const desfecho = await comCofre(
      () => ({ status: 200, corpo: JSON.stringify({ data: { data: { token: "efemero-1" } } }) }),
      () =>
        comEscopo((tx) =>
          resolverSegredoParaVerificacao(
            tx, { orgId: org, environmentId: env }, engenheiro, cid, conector,
          ),
        ),
    );
    expect(desfecho.ok).toBe(true);
    if (desfecho.ok) {
      expect(desfecho.alvo.segredo.valor).toBe("efemero-1");
      expect(desfecho.alvo.baseUrl).toBe("https://nautobot.cliente.test");
    }

    const [ev] = await h.admin<{ outcome: string; params_masked: Record<string, unknown> }[]>`
      select outcome, params_masked from audit_log
       where action = 'connector.secret_access' and correlation_id = ${cid}`;
    expect(ev!.outcome).toBe("sucesso");
    // Quem pediu, de qual conector, para quê. Nunca o valor.
    expect(Object.keys(ev!.params_masked).sort()).toEqual([
      "connector_id", "credential_id", "purpose",
    ]);
    expect(JSON.stringify(ev!.params_masked)).not.toContain("efemero-1");
  });

  // ------------------------------------------------- O TESTE DO CHAMADOR ÚNICO

  it("NENHUM segundo módulo importa a ponte", () => {
    const raiz = join(process.cwd());
    const permitidos = new Set([
      // O orquestrador da verificação — fluxo autorizado (ADR-0016).
      "lib/connectors/check.ts",
      // Sync Nautobot read-only — segundo fluxo autorizado (ADR-0022).
      "lib/sync/orchestrate.ts",
      // Leitura Oxidized — terceiro fluxo autorizado (0051).
      "lib/devices/oxidized-leitura.ts",
      // O próprio arquivo.
      "lib/connectors/secret-bridge.ts",
      // Este teste.
      "tests/integration/connector-secret-bridge.spec.ts",
      // Unitário que só mocka a ponte (não é chamador de produção).
      "tests/unit/oxidized-leitura-validacao.spec.ts",
      "tests/unit/connector-secret-bridge.spec.ts",
    ]);

    const ignorar = new Set(["node_modules", ".next", "dist", "coverage", ".git", "playwright-report"]);
    const encontrados: string[] = [];

    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        if (ignorar.has(nome)) continue;
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) { varrer(caminho); continue; }
        if (!/\.(ts|tsx|mts|mjs|js)$/.test(nome)) continue;
        const relativo = caminho.slice(raiz.length + 1);
        if (permitidos.has(relativo)) continue;
        if (/from\s+["'][^"']*connectors\/secret-bridge(\.js)?["']/.test(readFileSync(caminho, "utf8"))) {
          encontrados.push(relativo);
        }
      }
    };
    varrer(raiz);

    // O risco não é o caminho existir; é ele ganhar companhia. Um segundo
    // chamador transforma "a exceção" em "o jeito de ler segredo".
    expect(encontrados).toEqual([]);
  });

  it("a interface do cofre continua SEM método de leitura", () => {
    const fonte = readFileSync(join(process.cwd(), "lib/vault/client.ts"), "utf8");
    const interfaceVault = fonte.slice(
      fonte.indexOf("export interface Vault {"),
      fonte.indexOf("}", fonte.indexOf("export interface Vault {")),
    );
    // Um `read()` na interface seria chamável por qualquer módulo, e a garantia
    // viraria disciplina de revisão. A leitura mora na ponte, sem export do
    // transporte — para chamá-la é preciso importar o módulo que o teste acima
    // vigia.
    expect(interfaceVault).not.toMatch(/\bread\s*\(/);
    expect(interfaceVault).not.toMatch(/\bgetSecret\s*\(/);
  });
});
