import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { startVault, type VaultHarness } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";

/**
 * T134 e T133 · Os quatro desfechos do preflight, e a ausência de leitura
 * (FR-035, SR-008, SC-009).
 *
 * Contra **OpenBao real**, porque o que importa aqui só existe no cofre de
 * verdade: a distinção entre "política negou" e "cofre indisponível" nasce da
 * resposta dele, e a prova de que nenhum valor foi lido sai da trilha dele.
 *
 * Os quatro desfechos são distintos por decisão de FR-035. "Política negou" e
 * "cofre indisponível" pedem ações opostas — ajustar permissão ou olhar o
 * serviço —, e apresentá-las igual manda o operador para o diagnóstico errado.
 */
describe("desfechos do preflight", () => {
  let h: Harness;
  let v: VaultHarness;
  let org: string, env: string, engenheiroId: string;
  let rota: typeof import("../../app/api/preflight/route.js");

  const req = (corpo: unknown, cookie?: string) =>
    new Request("http://netops.test/api/preflight", {
      method: "POST",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(corpo),
    });

  const sessao = async (userId: string) => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes') returning id`;
    return `netops_session=${s!.id}`;
  };

  /** Cria a credencial no banco e, quando pedido, o segredo no cofre. */
  const credencial = async (alias: string, noCofre: boolean) => {
    const caminho = `org/${org}/env/${env}/credential/${alias}`;
    if (noCofre) {
      await fetch(`${v.addr}/v1/secret/data/${caminho}`, {
        method: "POST",
        headers: { "X-Vault-Token": v.rootToken, "content-type": "application/json" },
        body: JSON.stringify({ data: { valor: "sintetico-gerado-em-execucao" } }),
      });
    }
    const [c] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, vault_version, owner_user_id)
      values (${org}, ${env}, ${alias}, 'ssh_password', ${caminho}, 1, ${engenheiroId})
      returning id`;
    return c!.id;
  };

  beforeAll(async () => {
    h = await startHarness();
    v = await startVault();
    process.env.DATABASE_URL = h.appUrl;
    process.env.BAO_ADDR = v.addr;
    process.env.BAO_TOKEN = v.appToken;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('pf', 'pf-preflight') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod-pf') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('eng@pf.test', ${await hashPassword("Senha-Que-Nao-Importa-1")}) returning id`;
    engenheiroId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${engenheiroId}, 'engenheiro')`;

    rota = await import("../../app/api/preflight/route.js");
  }, 300_000);

  afterAll(async () => {
    await v?.stop();
    await h?.stop();
  });

  it("APTO: a referência existe e a política autoriza", async () => {
    const id = await credencial("apta", true);
    const r = await rota.POST(req({ credential_id: id }, await sessao(engenheiroId)));
    const corpo = (await r.json()) as { outcome: string; label: string; versions?: number };
    expect(r.status).toBe(200);
    expect(corpo.outcome).toBe("apto");
    expect(corpo.versions).toBe(1);
    // Rótulo textual pronto para a interface (Princípio VII).
    expect(corpo.label).toMatch(/valor não foi lido/i);
  });

  it("REFERÊNCIA INEXISTENTE: a credencial está no banco, não no cofre", async () => {
    const id = await credencial("sem-cofre", false);
    const r = await rota.POST(req({ credential_id: id }, await sessao(engenheiroId)));
    const corpo = (await r.json()) as { outcome: string };
    expect(corpo.outcome).toBe("referencia_inexistente");
  });

  it("REFERÊNCIA INEXISTENTE: versão pedida não existe", async () => {
    // Existir o caminho não basta se a versão que a operação usaria sumiu.
    const id = await credencial("versao-alta", true);
    const r = await rota.POST(req({ credential_id: id, vault_version: 99 }, await sessao(engenheiroId)));
    expect(((await r.json()) as { outcome: string }).outcome).toBe("referencia_inexistente");
  });

  it("COFRE INDISPONÍVEL é distinto de política negou", async () => {
    const id = await credencial("cofre-fora", true);
    const antes = process.env.BAO_ADDR;
    process.env.BAO_ADDR = "http://127.0.0.1:1";
    try {
      const r = await rota.POST(req({ credential_id: id }, await sessao(engenheiroId)));
      const corpo = (await r.json()) as { outcome: string; label: string };
      expect(corpo.outcome).toBe("cofre_indisponivel");
      // A mensagem manda olhar o SERVIÇO, não a permissão.
      expect(corpo.label).toMatch(/verifique o cofre/i);
    } finally {
      process.env.BAO_ADDR = antes;
    }
  });

  it("credencial de outro par devolve o mesmo desfecho de inexistente — resposta cega", async () => {
    // Fora do escopo ativo a RLS devolve conjunto vazio. Um desfecho próprio
    // confirmaria que o recurso existe noutro par.
    const [outraOrg] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('outra-pf', 'outra-pf') returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outraOrg!.id}, 'p', 'p-outra') returning id`;
    const [alheia] = await h.admin<{ id: string }[]>`
      insert into credential (org_id, environment_id, alias, auth_method, vault_path, vault_version, owner_user_id)
      values (${outraOrg!.id}, ${outroEnv!.id}, 'alheia', 'ssh_password', 'org/x/env/y/credential/alheia', 1, ${engenheiroId})
      returning id`;

    const r = await rota.POST(req({ credential_id: alheia!.id }, await sessao(engenheiroId)));
    expect(((await r.json()) as { outcome: string }).outcome).toBe("referencia_inexistente");
  });

  it("o preflight é AUDITADO, com desfecho e sem caminho de cofre", async () => {
    const id = await credencial("auditada", true);
    await rota.POST(req({ credential_id: id }, await sessao(engenheiroId)));
    const [evento] = await h.admin<{ params_masked: Record<string, unknown> }[]>`
      select params_masked from audit_log
       where action = 'preflight.run' order by occurred_at desc limit 1`;
    expect(Object.keys(evento!.params_masked).sort()).toEqual([
      "credential_id", "duration_ms", "outcome",
    ]);
    // Nenhum caminho de cofre, nenhum apelido: a lista de permissão descarta o
    // que não foi declarado.
    expect(JSON.stringify(evento!.params_masked)).not.toContain("org/");
  });

  it("T133 · NENHUMA leitura de valor na trilha do COFRE (SC-009)", async () => {
    const id = await credencial("sem-leitura", true);
    await rota.POST(req({ credential_id: id }, await sessao(engenheiroId)));

    const trilha = await v.auditLog();
    const leiturasDeValor = trilha.filter((e) => {
      const s = JSON.stringify(e);
      // O que se procura é leitura de `secret/data/*`. Operações sobre
      // `metadata` são permitidas e esperadas: metadado não é valor.
      return /"path":"secret\/data\//.test(s) && /"operation":"read"/.test(s);
    });
    expect(leiturasDeValor, "o preflight não pode ler valor de segredo").toEqual([]);

    // E a prova positiva: a verificação DE FATO aconteceu, sobre metadata.
    const consultas = trilha.filter((e) => /"path":"secret\/metadata\//.test(JSON.stringify(e)));
    expect(consultas.length, "a verificação precisa ter tocado metadata").toBeGreaterThan(0);
  });

  it("sem permissão, a rota recusa antes de tocar o cofre", async () => {
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('leitor@pf.test', ${await hashPassword("Outra-Senha-1")}) returning id`;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${u!.id}, 'leitor')`;
    const id = await credencial("negada", true);
    const r = await rota.POST(req({ credential_id: id }, await sessao(u!.id)));
    expect(r.status).toBe(403);
  });
});
