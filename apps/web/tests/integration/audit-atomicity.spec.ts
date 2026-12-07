import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  startHarness,
  breakAuditWrites,
  restoreAuditWrites,
  type Harness,
} from "../support/containers.js";

/**
 * T021 · A garantia central do 1A.1 (FR-047, SC-019).
 *
 * Prova que registro e operação vivem ou morrem juntos. Sem este teste, FR-047
 * seria uma afirmação; com ele, é uma propriedade verificada contra o banco.
 *
 * O cenário é o que mais importa e o que menos se testa: a trilha falhando
 * DEPOIS de a operação já ter sido aplicada dentro da transação. Se a
 * auditoria fosse assíncrona ou "melhor esforço", o usuário existiria e o
 * registro não — exatamente a janela que a divisão em 1A.1/1A.2 abriria e que
 * esta garantia fecha sem infraestrutura nenhuma.
 */
describe("auditoria na mesma transação da operação", () => {
  let h: Harness;
  let org: string, env: string;

  const scoped = <T>(fn: (tx: import("postgres").TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true)`;
      await tx`select set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('org','org') returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org},'prod','prod') returning id`;
    env = e!.id;
  }, 180_000);

  afterAll(async () => h?.stop());

  it("com a trilha sadia, operação e registro persistem juntos", async () => {
    await scoped(async (tx) => {
      await tx`insert into app_user (login, password_hash) values ('ana','h')`;
      await tx`insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until)
        values (${org}, ${env}, 'user.create', 'sucesso', 'c-ok', now() + interval '90 days')`;
    });
    const [u] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from app_user where login = 'ana'`;
    const [a] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where correlation_id = 'c-ok'`;
    expect(Number(u?.n)).toBe(1);
    expect(Number(a?.n)).toBe(1);
  });

  it("com a trilha quebrada, a OPERAÇÃO É REVERTIDA — não sobra usuário sem registro", async () => {
    await breakAuditWrites(h.admin);
    try {
      await expect(
        scoped(async (tx) => {
          await tx`insert into app_user (login, password_hash) values ('bruno','h')`;
          await tx`insert into audit_log
            (org_id, environment_id, action, outcome, correlation_id, retention_until)
            values (${org}, ${env}, 'user.create', 'sucesso', 'c-falha', now() + interval '90 days')`;
        }),
      ).rejects.toThrow(/falha injetada/);
    } finally {
      await restoreAuditWrites(h.admin);
    }

    // O ponto do teste: o usuário NÃO existe. A operação não aconteceu.
    const [u] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from app_user where login = 'bruno'`;
    expect(Number(u?.n)).toBe(0);

    const [a] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where correlation_id = 'c-falha'`;
    expect(Number(a?.n)).toBe(0);
  });

  it("nenhuma operação registrável sobrevive sem registro", async () => {
    const [users] = await h.admin<{ n: string }[]>`select count(*)::text as n from app_user`;
    const [audits] = await h.admin<{ n: string }[]>`
      select count(*)::text as n from audit_log where action = 'user.create'`;
    expect(Number(users?.n)).toBe(Number(audits?.n));
  });
});
