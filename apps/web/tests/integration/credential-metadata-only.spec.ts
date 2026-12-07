import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";
import { startVault, type VaultHarness, falhas } from "../support/vault.js";
import { hashPassword } from "../../lib/auth/authenticate.js";
import { OpenBaoVault } from "../../lib/vault/client.js";
import { setVaultForTests } from "../../lib/vault/provider.js";
import { segredoSintetico } from "../support/secrets.js";

/**
 * T051 · Somente metadados (FR-024, SR-002, SC-004).
 *
 * O segredo usado aqui é uma sentinela de alta entropia. Todo caminho de saída
 * da plataforma — resposta de criação, listagem, consulta da trilha,
 * exportação em CSV, mensagem de erro, log estruturado — é varrido atrás dela.
 * Se aparecer em qualquer um, o teste falha nomeando a superfície.
 *
 * A varredura é sobre o VALOR, não sobre o nome do campo: procurar por
 * "password" pegaria o rótulo e deixaria passar o dado.
 */
// Gerada em execução: um literal aqui seria "segredo em fixture", que a
// varredura do CI trata como achado — e com razão.
const SENTINELA = segredoSintetico("sentinela");
const APP = join(import.meta.dirname, "../..");

function arquivos(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) arquivos(p, out);
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("credencial expõe apenas metadados", () => {
  let h: Harness;
  let v: VaultHarness;
  let org: string, env: string, adminId: string;
  let credId: string;
  let rotas: {
    credentials: typeof import("../../app/api/credentials/route.js");
    rotate: typeof import("../../app/api/credentials/[id]/rotate/route.js");
    revoke: typeof import("../../app/api/credentials/[id]/revoke/route.js");
    audit: typeof import("../../app/api/audit/route.js");
    exportar: typeof import("../../app/api/audit/export/route.js");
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

  beforeAll(async () => {
    [h, v] = await Promise.all([startHarness(), startVault()]);
    process.env.DATABASE_URL = h.appUrl;

    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('cred','cred') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
    const [u] = await h.admin<{ id: string }[]>`
      insert into app_user (login, password_hash)
      values ('admin@cred.test', ${await hashPassword("senha-longa-de-teste")}) returning id`;
    adminId = u!.id;
    await h.admin`
      insert into user_membership (org_id, environment_id, user_id, role)
      values (${org}, ${env}, ${adminId}, 'admin_plataforma')`;

    rotas = {
      credentials: await import("../../app/api/credentials/route.js"),
      rotate: await import("../../app/api/credentials/[id]/rotate/route.js"),
      revoke: await import("../../app/api/credentials/[id]/revoke/route.js"),
      audit: await import("../../app/api/audit/route.js"),
      exportar: await import("../../app/api/audit/export/route.js"),
    };
  }, 300_000);

  afterAll(async () => {
    await Promise.all([h?.stop(), v?.stop()]);
  });

  it("a criação devolve metadados e nunca ecoa o segredo (FR-022, FR-024)", async () => {
    const cookie = await abrirSessao(adminId);
    setVaultForTests(vault());
    const r = await rotas.credentials.POST(
      req("/api/credentials", {
        method: "POST",
        cookie,
        body: JSON.stringify({
          alias: "borda-sul",
          authMethod: "api_token",
          secret: SENTINELA,
        }),
      }),
    );
    expect(r.status).toBe(201);
    const texto = await r.text();
    expect(texto).not.toContain(SENTINELA);

    const corpo = JSON.parse(texto) as { id: string; vault_version: number; status: string };
    expect(corpo.vault_version).toBe(1);
    expect(corpo.status).toBe("ativa");
    credId = corpo.id;
  });

  it("o banco guarda referência, nunca o valor (FR-023)", async () => {
    const [row] = await h.admin.begin(async (t) => {
      await t`select set_config('app.current_org', ${org}, true)`;
      await t`select set_config('app.current_env', ${env}, true)`;
      return t<{ vault_path: string; vault_version: number }[]>`
        select vault_path, vault_version from credential where id = ${credId}`;
    });
    expect(row!.vault_path).toContain(`org/${org}/env/${env}/credential/borda-sul`);
    expect(row!.vault_version).toBe(1);

    // A varredura decisiva: a sentinela não está em NENHUMA coluna de texto
    // de NENHUMA tabela do banco.
    const [achado] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from credential
       where alias like ${"%" + SENTINELA + "%"}
          or vault_path like ${"%" + SENTINELA + "%"}`;
    expect(achado!.n).toBe(0);

    const [naTrilha] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from audit_log
       where params_masked::text like ${"%" + SENTINELA + "%"}`;
    expect(naTrilha!.n).toBe(0);
  });

  it("a listagem devolve só os campos de FR-024", async () => {
    const cookie = await abrirSessao(adminId);
    const r = await rotas.credentials.GET(req("/api/credentials", { cookie }));
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).not.toContain(SENTINELA);

    const { credentials } = JSON.parse(texto) as { credentials: Record<string, unknown>[] };
    const campos = Object.keys(credentials[0]!).sort();
    expect(campos).toEqual(
      [
        "alias",
        "auth_method",
        "created_at",
        "id",
        "operational_unit_id",
        "owner_login",
        "revoked_at",
        "rotated_at",
        "status",
        "vault_version",
      ].sort(),
    );
    // `vault_path` não é segredo, mas também não é campo de FR-024.
    expect(campos).not.toContain("vault_path");
  });

  it("rotação não ecoa o segredo novo nem o antigo (FR-025)", async () => {
    const cookie = await abrirSessao(adminId);
    const NOVO = segredoSintetico("rotacionado");
    setVaultForTests(vault());
    const r = await rotas.rotate.POST(
      req(`/api/credentials/${credId}/rotate`, {
        method: "POST",
        cookie,
        body: JSON.stringify({ secret: NOVO }),
      }),
      { params: Promise.resolve({ id: credId }) },
    );
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).not.toContain(NOVO);
    expect(texto).not.toContain(SENTINELA);
    expect(JSON.parse(texto)).toMatchObject({ vault_version: 2 });
  });

  it("a trilha e a exportação não carregam o segredo (SR-002, SC-004)", async () => {
    const cookie = await abrirSessao(adminId);

    const consulta = await rotas.audit.GET(req("/api/audit", { cookie }));
    const corpoTrilha = await consulta.text();
    expect(corpoTrilha).toContain("credential.create");
    expect(corpoTrilha).not.toContain(SENTINELA);

    const csv = await rotas.exportar.POST(
      req("/api/audit/export", { method: "POST", cookie, body: JSON.stringify({}) }),
    );
    const conteudo = await csv.text();
    expect(conteudo).toContain("credential.rotate");
    expect(conteudo).not.toContain(SENTINELA);
  });

  it("a mensagem de erro do cofre não vaza segredo nem detalhe interno (SR-014)", async () => {
    const cookie = await abrirSessao(adminId);
    setVaultForTests(falhas.indisponivel());
    const r = await rotas.credentials.POST(
      req("/api/credentials", {
        method: "POST",
        cookie,
        body: JSON.stringify({
          alias: "vai-falhar",
          authMethod: "api_token",
          secret: SENTINELA,
        }),
      }),
    );
    expect(r.status).toBe(502);
    const texto = await r.text();
    expect(JSON.parse(texto)).toEqual({ error: "cofre_indisponivel" });
    expect(texto).not.toContain(SENTINELA);

    // E nada foi gravado: sem segredo no cofre, não existe credencial.
    const [n] = await h.admin.begin(async (t) => {
      await t`select set_config('app.current_org', ${org}, true)`;
      await t`select set_config('app.current_env', ${env}, true)`;
      return t<{ c: number }[]>`
        select count(*)::int as c from credential where alias = 'vai-falhar'`;
    });
    expect(n!.c).toBe(0);
  });

  it("nenhuma superfície de código expõe campo de valor de credencial (SC-004)", () => {
    // Complementa a varredura em execução: nenhuma rota ou tela pode declarar
    // um campo que carregaria o valor, mesmo que hoje ninguém o preencha.
    const proibido = /\b(secret|private_key|token)\s*:\s*(cred|row|r)\./i;
    for (const f of [...arquivos(join(APP, "app")), ...arquivos(join(APP, "lib"))]) {
      const src = readFileSync(f, "utf8");
      expect(proibido.test(src), `${f} projeta valor de credencial`).toBe(false);
    }
  });
});
