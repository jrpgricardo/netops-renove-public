import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import { recordSystemAudit } from "@/lib/audit/writer.js";

/**
 * Migração 0015 · Escopo de sistema na trilha, pelo PAPEL DA APLICAÇÃO (B-011).
 *
 * Este arquivo existe por causa de um defeito que passou por todos os testes de
 * integração da US2: eles gravavam pelo papel **dono**, que não é submetido à
 * RLS. Com o papel de produção, `org_id` nulo violava `audit_scope` e o worker
 * legítimo recebia 500 — descoberto só na validação ponta a ponta no Compose.
 *
 * Daí a regra que este arquivo aplica: **tudo aqui usa `h.app`**. Provar com o
 * dono o que só o papel da aplicação executa é provar outra coisa.
 */
describe("escopo de sistema na trilha, sob o papel da aplicação", () => {
  let h: Harness;
  let org: string;
  let env: string;

  /** Abre transação pelo papel da APLICAÇÃO com o escopo fixado, como a requisição faz. */
  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      // As chaves são `app.current_org` / `app.current_env` — os nomes que
      // `current_org()` e `current_env()` leem (0002). Nomes parecidos porém
      // errados não dão erro: `current_setting(..., true)` devolve vazio, o
      // escopo fica nulo, e o teste passa por VACUIDADE. Foi o que aconteceu
      // aqui em 2026-08-29, e só apareceu quando um caso precisou GRAVAR em
      // escopo de tenant.
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org 0015', ${`org-0015-${Date.now()}`})
      returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod')
      returning id`;
    env = e!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  const evento = {
    action: "worker.identity_rejected" as const,
    outcome: "negado" as const,
    actorId: null,
    correlationId: "c-0015",
    params: { subject_dn: "CN=impostor", reason: "identidade_desconhecida" },
  };

  it("o papel da aplicação GRAVA evento em escopo de sistema", async () => {
    // O caso que a política de 0003 tornava impossível.
    await expect(comEscopo((tx) => recordSystemAudit(tx, evento))).resolves.toBeUndefined();
  });

  it("a linha ficou com org_id e environment_id nulos", async () => {
    const [linha] = await h.admin<{ org_id: string | null; environment_id: string | null }[]>`
      select org_id, environment_id from audit_log where correlation_id = 'c-0015'`;
    expect(linha!.org_id).toBeNull();
    expect(linha!.environment_id).toBeNull();
  });

  it("a aplicação NÃO lê a trilha de sistema de dentro de uma sessão de tenant", async () => {
    // Assimetria deliberada: gravar é obrigação, ler é ato de plataforma. Um
    // evento de sistema carrega recusa de identidade da INSTALAÇÃO, e devolvê-lo
    // dentro da sessão de um tenant vazaria sinal de segurança entre organizações.
    const linhas = await comEscopo(
      (tx) => tx`select id from audit_log where correlation_id = 'c-0015'`,
    );
    expect(linhas).toHaveLength(0);
  });

  it("o papel dono continua enxergando a trilha de sistema", async () => {
    const linhas = await h.admin`select id from audit_log where correlation_id = 'c-0015'`;
    expect(linhas).toHaveLength(1);
  });

  it("a aplicação continua sem gravar no par de OUTRA organização", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org B', ${`org-b-${Date.now()}`})
      returning id`;
    const [outroEnv] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${outra!.id}, 'prod', 'prod')
      returning id`;

    await expect(
      comEscopo(
        (tx) => tx`
          insert into audit_log
            (org_id, environment_id, action, outcome, correlation_id, retention_until)
          values (${outra!.id}, ${outroEnv!.id}, 'admin.login', 'sucesso', 'c-vazamento', 'infinity')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});
