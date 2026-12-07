import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T119 · Administração de identidades de serviço (FR-033, ADR-0010).
 *
 * Emitir o certificado não basta: sem linha em `service_identity`, a fronteira
 * recusa tudo — corretamente, e sem que ninguém entenda por quê. Este é o
 * segundo ato, e ele vive FORA da aplicação: quem registra é o papel dono.
 *
 * O script é executado de verdade contra o banco, com os mesmos parâmetros que
 * o operador passaria. Ler o SQL e concluir que ele funciona seria o erro que
 * esta sessão já cometeu uma vez.
 */
const RAIZ = join(import.meta.dirname, "../../../..");
const SQL = readFileSync(join(RAIZ, "db/admin/service_identity.sql"), "utf8");

describe("script administrativo de identidades de serviço", () => {
  let h: Harness;

  /**
   * Executa o script como o `psql -v` faria: substitui as variáveis e roda.
   *
   * `BEGIN`/`COMMIT` saem porque o driver os recusa dentro de `unsafe()` — a
   * transação é aberta por `begin()`, que é o equivalente do que o psql faz ao
   * processar o arquivo. O conteúdo executado é o mesmo, linha por linha.
   */
  const executar = (vars: Record<string, string>) => {
    let sql = SQL;
    for (const [k, v] of Object.entries(vars)) {
      sql = sql.replaceAll(`:'${k}'`, `'${v.replaceAll("'", "''")}'`);
    }
    sql = sql
      .replace(/^\\set .*$/gm, "")
      .replace(/^BEGIN;$/gm, "")
      .replace(/^COMMIT;$/gm, "");
    return h.admin.begin((t) => t.unsafe(sql));
  };

  beforeAll(async () => {
    h = await startHarness();
  }, 180_000);
  afterAll(async () => h?.stop());

  it("registra uma identidade e deixa o ato na trilha", async () => {
    await executar({
      acao: "registrar", nome: "worker-1",
      subject_dn: "CN=worker,O=NetOps,OU=Servico",
      fingerprint: "AA:BB:CC", acoes: "{preflight.run,audit.ingest}",
    });

    const [linha] = await h.admin<{ status: string; authorized_actions: string[] }[]>`
      select status, authorized_actions from service_identity where name = 'worker-1'`;
    expect(linha?.status).toBe("ativa");
    expect(linha?.authorized_actions).toContain("audit.ingest");

    const [evento] = await h.admin<{ org_id: string | null; params_masked: Record<string, unknown> }[]>`
      select org_id, params_masked from audit_log where action = 'service_identity.registered'`;
    // Identidade de serviço não pertence a tenant: o evento vai para escopo de
    // SISTEMA, e nulo aqui significa sistema — não escopo desconhecido.
    expect(evento?.org_id).toBeNull();
    expect(evento?.params_masked["name"]).toBe("worker-1");
  });

  it("a trilha do ato administrativo não é descartável por retenção", async () => {
    // A comparação acontece no BANCO: 'infinity' chega ao driver como um Date
    // inválido, e comparar do lado do JavaScript testaria a serialização, não a
    // retenção.
    const [evento] = await h.admin<{ infinito: boolean }[]>`
      select retention_until = 'infinity'::timestamptz as infinito
        from audit_log where action = 'service_identity.registered'`;
    expect(evento?.infinito, "ato de plataforma não é descartável").toBe(true);
  });

  it("rotaciona o certificado: a impressão muda, a identidade permanece", async () => {
    await executar({ acao: "rotacionar", nome: "worker-1", fingerprint: "DD:EE:FF", subject_dn: "", acoes: "{}" });
    const [linha] = await h.admin<{ fingerprint_sha256: string; status: string }[]>`
      select fingerprint_sha256, status from service_identity where name = 'worker-1'`;
    expect(linha?.fingerprint_sha256).toBe("DD:EE:FF");
    expect(linha?.status).toBe("ativa");
  });

  it("recusa rotacionar identidade inexistente", async () => {
    await expect(
      executar({ acao: "rotacionar", nome: "nao-existe", fingerprint: "11:22", subject_dn: "", acoes: "{}" }),
    ).rejects.toThrow(/identidade_inexistente/);
  });

  it("revoga, e a revogação é coerente com a data", async () => {
    await executar({ acao: "revogar", nome: "worker-1", subject_dn: "", fingerprint: "", acoes: "{}" });
    const [linha] = await h.admin<{ status: string; revoked_at: Date | null }[]>`
      select status, revoked_at from service_identity where name = 'worker-1'`;
    expect(linha?.status).toBe("revogada");
    expect(linha?.revoked_at).not.toBeNull();
  });

  it("revogar de novo não é erro, e NÃO reescreve a data da primeira", async () => {
    const [antes] = await h.admin<{ revoked_at: Date }[]>`
      select revoked_at from service_identity where name = 'worker-1'`;
    await executar({ acao: "revogar", nome: "worker-1", subject_dn: "", fingerprint: "", acoes: "{}" });
    const [depois] = await h.admin<{ revoked_at: Date }[]>`
      select revoked_at from service_identity where name = 'worker-1'`;
    // O momento da revogação é o que a trilha registrou; reescrevê-lo faria a
    // tabela discordar da trilha.
    expect(depois?.revoked_at?.getTime()).toBe(antes?.revoked_at?.getTime());
  });

  it("NÃO ressuscita identidade revogada por rotação — revogar é irreversível", async () => {
    await expect(
      executar({ acao: "rotacionar", nome: "worker-1", fingerprint: "99:88", subject_dn: "", acoes: "{}" }),
    ).rejects.toThrow(/identidade_revogada/);
  });

  it("recusa ação desconhecida", async () => {
    await expect(
      executar({ acao: "apagar", nome: "worker-1", subject_dn: "", fingerprint: "", acoes: "{}" }),
    ).rejects.toThrow(/acao_desconhecida/);
  });

  it("a listagem não devolve chave, certificado nem qualquer material sensível", () => {
    const colunas = SQL.slice(SQL.lastIndexOf("SELECT name,"));
    for (const proibido of ["private", "key", "cert_pem", "password", "token", "secret"]) {
      expect(colunas.toLowerCase()).not.toContain(proibido);
    }
    // O que aparece já é público no certificado apresentado, mais o estado.
    expect(colunas).toContain("fingerprint_sha256");
    expect(colunas).toContain("status");
  });

  it("a aplicação continua sem poder registrar identidade", async () => {
    // Se ela pudesse cadastrar a identidade que ela mesma verifica, a
    // verificação deixaria de significar alguma coisa.
    await expect(
      h.app`insert into service_identity (name, subject_dn, fingerprint_sha256)
            values ('intrusa', 'CN=intrusa', 'FF:00')`,
    ).rejects.toThrow(/permission denied|permissão negada/i);
  });
});
