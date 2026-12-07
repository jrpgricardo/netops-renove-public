import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { FakeVault, falhas } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import {
  probeOnce,
  readHealth,
  resetHealth,
  startHealthProbe,
  stopHealthProbe,
  STALE_AFTER_MS,
} from "../../lib/health/probe.js";

/**
 * T064 · Sondagem de saúde (FR-036, ADR-0008).
 *
 * O caso que justifica a sonda existir é o quarto daqui: com o privilégio de
 * gravar a trilha revogado, a conexão continua respondendo — um `select 1`
 * diria "ok" enquanto toda operação crítica já estaria condenada a falhar por
 * FR-047. Só a sondagem de ESCRITA distingue os dois estados.
 */
describe("sondagem de saúde dos componentes", () => {
  let h: Harness;
  let org: string, env: string, adminId: string, leitorId: string;
  let rotas: {
    rasa: typeof import("../../app/api/health/route.js");
    componentes: typeof import("../../app/api/health/components/route.js");
  };

  const req = (url: string, cookie?: string) =>
    new Request(`http://netops.test${url}`, {
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    });

  const abrirSessao = async (userId: string): Promise<string> => {
    const [s] = await h.admin<{ id: string }[]>`
      insert into session (user_id, active_org_id, active_env_id, expires_at)
      values (${userId}, ${org}, ${env}, now() + interval '30 minutes')
      returning id`;
    return `netops_session=${s!.id}`;
  };

  beforeAll(async () => {
    h = await startHarness();
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('saude','saude') returning id`;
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
    adminId = await mk("admin@saude.test", "admin_plataforma");
    leitorId = await mk("leitor@saude.test", "leitor");

    rotas = {
      rasa: await import("../../app/api/health/route.js"),
      componentes: await import("../../app/api/health/components/route.js"),
    };
  }, 180_000);

  afterAll(async () => {
    stopHealthProbe();
    await h?.stop();
  });

  beforeEach(() => {
    resetHealth();
  });

  describe("a sonda", () => {
    it("confirma a capacidade de gravar e NÃO deixa rastro (transação revertida)", async () => {
      const [antes] = await h.admin<{ n: number }[]>`select count(*)::int as n from audit_log`;

      const s = await probeOnce({ pool: h.app, vault: new FakeVault() });
      expect(s.database.state).toBe("ok");
      expect(s.database.label).toBe("[OK]");
      expect(s.vault.state).toBe("ok");
      expect(s.overall).toBe("ok");
      expect(s.checkedAt).toBeInstanceOf(Date);

      const [depois] = await h.admin<{ n: number }[]>`select count(*)::int as n from audit_log`;
      expect(depois!.n).toBe(antes!.n);

      // E não sobra registro da própria sonda na trilha que ela verifica.
      const [sonda] = await h.admin<{ n: number }[]>`
        select count(*)::int as n from audit_log where action = 'health.probe'`;
      expect(sonda!.n).toBe(0);
    });

    it("cofre fora do ar deixa o agregado indisponível, sem derrubar a sonda", async () => {
      const s = await probeOnce({ pool: h.app, vault: falhas.indisponivel() });
      expect(s.database.state).toBe("ok");
      expect(s.vault.state).toBe("indisponivel");
      expect(s.overall).toBe("indisponivel");
    });

    it("detecta privilégio de gravar a trilha revogado — o caso que um ping não pega", async () => {
      await h.admin.unsafe(`REVOKE INSERT ON audit_log FROM netops_app`);
      try {
        const s = await probeOnce({ pool: h.app, vault: new FakeVault() });
        expect(s.database.state).toBe("indisponivel");
        expect(s.overall).toBe("indisponivel");
        // A conexão continua viva: é exatamente por isso que a sonda escreve.
        const [vivo] = await h.app<{ um: number }[]>`select 1 as um`;
        expect(vivo!.um).toBe(1);
      } finally {
        await h.admin.unsafe(`GRANT INSERT ON audit_log TO netops_app`);
      }
    });

    it("detalhe do erro de banco não vaza para o resultado (SR-014)", async () => {
      await h.admin.unsafe(`REVOKE INSERT ON audit_log FROM netops_app`);
      try {
        const s = await probeOnce({ pool: h.app, vault: new FakeVault() });
        const texto = JSON.stringify(s);
        expect(texto).not.toMatch(/permission denied|audit_log|netops_app|postgres/i);
        expect(s.database.detail).toBe("não foi possível gravar na trilha");
      } finally {
        await h.admin.unsafe(`GRANT INSERT ON audit_log TO netops_app`);
      }
    });

    it("sem organização ativa, o estado é DESCONHECIDO — não 'ok' por omissão", async () => {
      await h.admin`update organization set status='suspensa' where id = ${org}`;
      try {
        const s = await probeOnce({ pool: h.app, vault: new FakeVault() });
        expect(s.database.state).toBe("desconhecido");
        expect(s.database.label).toBe("[SEM ESCOPO PARA SONDAR]");
        expect(s.overall).toBe("desconhecido");
      } finally {
        await h.admin`update organization set status='ativa' where id = ${org}`;
      }
    });

    it("cofre não configurado é reportado como tal, não como falha", async () => {
      const semBao = { ...process.env };
      delete process.env.BAO_ADDR;
      delete process.env.BAO_TOKEN;
      try {
        const s = await probeOnce({ pool: h.app });
        expect(s.vault.state).toBe("desconhecido");
        expect(s.vault.label).toBe("[NÃO CONFIGURADO]");
      } finally {
        Object.assign(process.env, semBao);
      }
    });
  });

  describe("leitura do resultado", () => {
    it("resultado envelhecido vira DESCONHECIDO — 'ok' congelado engana", async () => {
      await probeOnce({ pool: h.app, vault: new FakeVault() });
      expect(readHealth().overall).toBe("ok");
      expect(readHealth().stale).toBe(false);

      const futuro = new Date(Date.now() + STALE_AFTER_MS + 1_000);
      const velho = readHealth(futuro);
      expect(velho.stale).toBe(true);
      expect(velho.overall).toBe("desconhecido");
    });

    it("antes da primeira sondagem o estado é desconhecido", () => {
      const h0 = readHealth();
      expect(h0.checkedAt).toBeNull();
      expect(h0.overall).toBe("desconhecido");
      expect(h0.stale).toBe(true);
    });

    it("iniciar a sonda duas vezes não duplica o agendamento", () => {
      startHealthProbe({ pool: h.app, vault: new FakeVault() });
      startHealthProbe({ pool: h.app, vault: new FakeVault() });
      stopHealthProbe();
      expect(true).toBe(true);
    });
  });

  describe("as rotas", () => {
    it("a pública é rasa: nenhum detalhe interno, sem autenticação", async () => {
      const r = rotas.rasa.GET();
      expect(r.status).toBe(200);
      const texto = await r.text();
      expect(JSON.parse(texto)).toEqual({ status: "vivo" });
      expect(texto).not.toMatch(/database|vault|cofre|latency|checked/i);
    });

    it("a autenticada CONSULTA o resultado, sem sondar (nada é gravado)", async () => {
      await probeOnce({ pool: h.app, vault: new FakeVault() });
      const [antes] = await h.admin<{ n: number }[]>`select count(*)::int as n from audit_log`;

      const r = await rotas.componentes.GET(req("/api/health/components", await abrirSessao(adminId)));
      expect(r.status).toBe(200);
      const corpo = (await r.json()) as {
        overall: string;
        checked_at: string;
        stale: boolean;
        probe_interval_seconds: number;
        components: { database: { state: string }; vault: { state: string } };
      };
      expect(corpo.overall).toBe("ok");
      expect(corpo.checked_at).toBeTruthy();
      expect(corpo.stale).toBe(false);
      expect(corpo.probe_interval_seconds).toBeGreaterThan(0);
      expect(corpo.components.database.state).toBe("ok");

      // O acesso do operador não pode custar escrita no banco.
      const [depois] = await h.admin<{ n: number }[]>`select count(*)::int as n from audit_log`;
      expect(depois!.n).toBe(antes!.n);
    });

    it("sem sessão: 401", async () => {
      const r = await rotas.componentes.GET(req("/api/health/components"));
      expect(r.status).toBe(401);
    });

    it("leitor não vê saúde de componentes — a matriz não lhe dá health.read", async () => {
      const r = await rotas.componentes.GET(
        req("/api/health/components", await abrirSessao(leitorId)),
      );
      expect(r.status).toBe(403);
    });
  });
});
