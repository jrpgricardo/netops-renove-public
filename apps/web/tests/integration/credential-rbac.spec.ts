import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { startVault, type VaultHarness, falhas } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { OpenBaoVault } from "../../lib/vault/client.js";
import { setVaultForTests } from "../../lib/vault/provider.js";
import { segredoSintetico } from "../support/secrets.js";

/**
 * T053 · Perfil no ciclo de vida da credencial (FR-022, SR-003, FR-051).
 *
 * A matriz concede criação, rotação e revogação a `admin_plataforma` e
 * `engenheiro`. Analista NOC e Leitor leem metadados e nada mais.
 *
 * O caso que merece mais atenção é a revogação: ela destrói segredo sem volta,
 * então precisa exigir confirmação explícita e advertida (FR-051) além do
 * perfil. Os dois controles são independentes — perfil errado com confirmação
 * correta é recusado, e perfil correto sem confirmação também.
 */
describe("perfil no ciclo de vida da credencial", () => {
  let h: Harness;
  let v: VaultHarness;
  let org: string, env: string;
  let adminId: string, engenheiroId: string, analistaId: string, leitorId: string;
  let rotas: {
    credentials: typeof import("../../app/api/credentials/route.js");
    rotate: typeof import("../../app/api/credentials/[id]/rotate/route.js");
    revoke: typeof import("../../app/api/credentials/[id]/revoke/route.js");
  };

  const req = (url: string, init: RequestInit & { cookie?: string } = {}) =>
    new Request(`http://netops.test${url}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.headers ?? {}),
      },
    });

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  const vault = () => new OpenBaoVault(v.addr, v.appToken);

  const criar = async (cookie: string, alias: string) => {
    setVaultForTests(vault());
    return rotas.credentials.POST(
      req("/api/credentials", {
        method: "POST",
        cookie,
        body: JSON.stringify({ alias, authMethod: "api_token", secret: segredoSintetico() }),
      }),
    );
  };

  const revogar = async (cookie: string, id: string, body: unknown) => {
    setVaultForTests(vault());
    return rotas.revoke.POST(
      req(`/api/credentials/${id}/revoke`, {
        method: "POST",
        cookie,
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    );
  };

  beforeAll(async () => {
    [h, v] = await Promise.all([startHarness(), startVault()]);
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('rbaccred','rbaccred') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;

    const hash = await hashPassword("senha-longa-de-teste");
    const mk = async (login: string, role: string) => {
      const [u] = await h.admin<{ id: string }[]>`
        insert into app_user (login, password_hash) values (${login}, ${hash}) returning id`;
      await h.admin`
        insert into user_membership (org_id, environment_id, user_id, role)
        values (${org}, ${env}, ${u!.id}, ${role})`;
      return u!.id;
    };
    adminId = await mk("admin@rbaccred.test", "admin_plataforma");
    engenheiroId = await mk("eng@rbaccred.test", "engenheiro");
    analistaId = await mk("noc@rbaccred.test", "analista_noc");
    leitorId = await mk("leitor@rbaccred.test", "leitor");

    rotas = {
      credentials: await import("../../app/api/credentials/route.js"),
      rotate: await import("../../app/api/credentials/[id]/rotate/route.js"),
      revoke: await import("../../app/api/credentials/[id]/revoke/route.js"),
    };
  }, 300_000);

  afterAll(async () => {
    await Promise.all([h?.stop(), v?.stop()]);
  });

  describe("criação (FR-022)", () => {
    it("engenheiro cria no escopo ativo", async () => {
      const r = await criar(await abrirSessao(engenheiroId), "criada-pelo-eng");
      expect(r.status).toBe(201);
    });

    it("administrador cria", async () => {
      const r = await criar(await abrirSessao(adminId), "criada-pelo-admin");
      expect(r.status).toBe(201);
    });

    it("analista NOC não cria, e a recusa fica registrada (SR-003)", async () => {
      const r = await criar(await abrirSessao(analistaId), "nao-deve-existir");
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: "acesso_negado" });

      const [ev] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<{ params_masked: { action_attempted: string }; actor_id: string }[]>`
          select params_masked, actor_id from audit_log where action = 'authz.denied'
           order by occurred_at desc limit 1`;
      });
      expect(ev!.params_masked.action_attempted).toBe("credential.create");
      expect(ev!.actor_id).toBe(analistaId);
    });

    it("leitor não cria", async () => {
      const r = await criar(await abrirSessao(leitorId), "tambem-nao");
      expect(r.status).toBe(403);
    });

    it("todos os perfis LEEM os metadados (credential.read é de todos)", async () => {
      for (const id of [adminId, engenheiroId, analistaId, leitorId]) {
        const r = await rotas.credentials.GET(
          req("/api/credentials", { cookie: await abrirSessao(id) }),
        );
        expect(r.status, `perfil ${id} não leu`).toBe(200);
      }
    });
  });

  describe("rotação (FR-025)", () => {
    let alvo: string;

    beforeAll(async () => {
      const r = await criar(await abrirSessao(adminId), "para-rotacionar");
      alvo = ((await r.json()) as { id: string }).id;
    });

    it("engenheiro rotaciona", async () => {
      setVaultForTests(vault());
      const r = await rotas.rotate.POST(
        req(`/api/credentials/${alvo}/rotate`, {
          method: "POST",
          cookie: await abrirSessao(engenheiroId),
          body: JSON.stringify({ secret: segredoSintetico() }),
        }),
        { params: Promise.resolve({ id: alvo }) },
      );
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ vault_version: 2 });
    });

    it("analista não rotaciona", async () => {
      setVaultForTests(vault());
      const r = await rotas.rotate.POST(
        req(`/api/credentials/${alvo}/rotate`, {
          method: "POST",
          cookie: await abrirSessao(analistaId),
          body: JSON.stringify({ secret: segredoSintetico() }),
        }),
        { params: Promise.resolve({ id: alvo }) },
      );
      expect(r.status).toBe(403);
    });
  });

  describe("revogação (FR-051)", () => {
    let alvo: string;

    beforeAll(async () => {
      const r = await criar(await abrirSessao(adminId), "para-revogar");
      alvo = ((await r.json()) as { id: string }).id;
      // Duas versões, para a contagem de destruição ter o que contar.
      setVaultForTests(vault());
      await rotas.rotate.POST(
        req(`/api/credentials/${alvo}/rotate`, {
          method: "POST",
          cookie: await abrirSessao(adminId),
          body: JSON.stringify({ secret: segredoSintetico() }),
        }),
        { params: Promise.resolve({ id: alvo }) },
      );
    });

    it("analista não revoga, mesmo confirmando", async () => {
      const r = await revogar(await abrirSessao(analistaId), alvo, { confirmed: true });
      expect(r.status).toBe(403);
    });

    it("sem confirmação: 409 com apelido, escopo, método, impacto e advertência", async () => {
      const r = await revogar(await abrirSessao(engenheiroId), alvo, {});
      expect(r.status).toBe(409);
      const corpo = (await r.json()) as {
        error: string;
        irreversible: boolean;
        warning: string;
        credential: Record<string, unknown>;
      };
      expect(corpo.error).toBe("confirmacao_necessaria");
      expect(corpo.irreversible).toBe(true);
      expect(corpo.warning).toMatch(/NÃO PODE SER DESFEITA/);
      expect(corpo.warning).toMatch(/reativação/i);
      expect(corpo.credential).toMatchObject({
        alias: "para-revogar",
        auth_method: "api_token",
        environment_slug: "prod",
        current_version: 2,
      });
      expect(corpo.credential.method_label).toBeTruthy();
      expect(corpo.credential.owner_login).toBe("admin@rbaccred.test");
      // O resumo não carrega nada que se pareça com segredo.
      expect(JSON.stringify(corpo)).not.toMatch(/token-forte|segunda-versao|vault_path/);

      // E nada foi destruído: a credencial continua ativa.
      const [c] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<{ status: string }[]>`select status from credential where id = ${alvo}`;
      });
      expect(c!.status).toBe("ativa");
    });

    it("confirmação com valor que não é `true` também é recusada", async () => {
      for (const valor of ["true", 1, "sim", null]) {
        const r = await revogar(await abrirSessao(engenheiroId), alvo, { confirmed: valor });
        expect(r.status, `aceitou ${JSON.stringify(valor)}`).toBe(409);
      }
    });

    it("confirmada: destrói todas as versões e registra o que foi destruído", async () => {
      const r = await revogar(await abrirSessao(engenheiroId), alvo, { confirmed: true });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ revoked: true, vault_versions_destroyed: 2 });

      const [c] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<{ status: string; revoked_at: Date | null }[]>`
          select status, revoked_at from credential where id = ${alvo}`;
      });
      // FR-051: o registro PERMANECE, com estado revogada, para a auditoria.
      expect(c!.status).toBe("revogada");
      expect(c!.revoked_at).not.toBeNull();

      const [ev] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<
          {
            actor_id: string;
            occurred_at: Date;
            outcome: string;
            params_masked: {
              credential_id: string;
              vault_versions_destroyed: number;
              vault_path: string;
            };
          }[]
        >`select actor_id, occurred_at, outcome, params_masked from audit_log
            where action = 'credential.revoke' order by occurred_at desc limit 1`;
      });
      expect(ev!.actor_id).toBe(engenheiroId);
      expect(ev!.outcome).toBe("sucesso");
      expect(ev!.occurred_at).toBeInstanceOf(Date);
      expect(ev!.params_masked.vault_versions_destroyed).toBe(2);
      expect(ev!.params_masked.vault_path).toContain(`org/${org}/env/${env}/credential/`);
      // Nenhum valor sensível no registro.
      expect(JSON.stringify(ev!.params_masked)).not.toMatch(/token-forte|segunda-versao/);
    });

    it("o segredo realmente sumiu do cofre — não é só marcação de estado", async () => {
      const res = await fetch(
        `${v.addr}/v1/secret/metadata/org/${org}/env/${env}/credential/para-revogar`,
        { headers: { "X-Vault-Token": v.rootToken } },
      );
      expect(res.status).toBe(404);
    });

    it("não existe reativação: revogar de novo é recusado", async () => {
      const r = await revogar(await abrirSessao(engenheiroId), alvo, { confirmed: true });
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "credencial_revogada" });
    });

    it("credencial revogada não aceita rotação", async () => {
      setVaultForTests(vault());
      const r = await rotas.rotate.POST(
        req(`/api/credentials/${alvo}/rotate`, {
          method: "POST",
          cookie: await abrirSessao(adminId),
          body: JSON.stringify({ secret: segredoSintetico() }),
        }),
        { params: Promise.resolve({ id: alvo }) },
      );
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ error: "credencial_revogada" });
    });
  });

  describe("falhas controladas do cofre (duplo do adaptador)", () => {
    it("política negada vira 502 sanitizado, sem gravar credencial", async () => {
      setVaultForTests(falhas.negado());
      const r = await rotas.credentials.POST(
        req("/api/credentials", {
          method: "POST",
          cookie: await abrirSessao(adminId),
          body: JSON.stringify({
            alias: "politica-negada",
            authMethod: "api_token",
            secret: segredoSintetico(),
          }),
        }),
      );
      expect(r.status).toBe(502);
      expect(await r.json()).toEqual({ error: "cofre_indisponivel" });
    });

    it("timeout do cofre não deixa credencial meio-criada", async () => {
      setVaultForTests(falhas.timeout());
      await rotas.credentials.POST(
        req("/api/credentials", {
          method: "POST",
          cookie: await abrirSessao(adminId),
          body: JSON.stringify({
            alias: "timeout",
            authMethod: "api_token",
            secret: segredoSintetico(),
          }),
        }),
      );
      const [n] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<{ c: number }[]>`
          select count(*)::int as c from credential where alias in ('timeout','politica-negada')`;
      });
      expect(n!.c).toBe(0);
    });

    it("versão inexistente na revogação vira 404, e a credencial NÃO é marcada", async () => {
      const criada = await criar(await abrirSessao(adminId), "sumida-do-cofre");
      const id = ((await criada.json()) as { id: string }).id;

      setVaultForTests(falhas.naoEncontrado());
      const r = await rotas.revoke.POST(
        req(`/api/credentials/${id}/revoke`, {
          method: "POST",
          cookie: await abrirSessao(adminId),
          body: JSON.stringify({ confirmed: true }),
        }),
        { params: Promise.resolve({ id }) },
      );
      expect(r.status).toBe(404);

      // O estado no banco não pode dizer "revogada" se a destruição falhou:
      // seria acreditar numa revogação que não aconteceu.
      const [c] = await h.admin.begin(async (t) => {
        await t`select set_config('app.current_org', ${org}, true)`;
        await t`select set_config('app.current_env', ${env}, true)`;
        return t<{ status: string }[]>`select status from credential where id = ${id}`;
      });
      expect(c!.status).toBe("ativa");
    });
  });
});
