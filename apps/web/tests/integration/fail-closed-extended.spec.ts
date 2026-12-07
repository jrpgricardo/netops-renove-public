import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { TrilhaIndisponivelError, trilhaPodePersistir, comFalhaFechada } from "@/lib/audit/availability.js";

/**
 * T142/T150 · Falha fechada ESTENDIDA (FR-021, SR-006).
 *
 * A auditoria transacional já protege a operação que compartilha transação com o
 * registro: se a trilha falha, a operação reverte junto. O buraco é a operação
 * crítica que **não** compartilha transação — ela terminaria com sucesso e
 * ficaria sem registro, que é justamente o estado que um atacante quer produzir.
 *
 * Aqui a operação é recusada ANTES de acontecer.
 */
describe("falha fechada além da transação compartilhada", () => {
  let h: Harness;

  beforeAll(async () => { h = await startHarness(); }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("com a trilha gravável, a sondagem confirma", async () => {
    await expect(trilhaPodePersistir(h.admin)).resolves.toBe(true);
  });

  it("a sondagem NÃO deixa resíduo na trilha", async () => {
    const contar = async () => {
      const [linha] = await h.admin<{ count: string }[]>`select count(*) from audit_log`;
      return linha!.count;
    };
    const antes = await contar();
    await trilhaPodePersistir(h.admin);
    const depois = await contar();
    // Uma sondagem que grava polui a trilha com eventos que nunca ocorreram.
    expect(depois).toBe(antes);
  });

  it("operação crítica roda quando a trilha pode persistir", async () => {
    const r = await comFalhaFechada(h.admin, () => Promise.resolve("concluida"));
    expect(r).toBe("concluida");
  });

  it("com a trilha indisponível, a operação é RECUSADA e não executa", async () => {
    await h.admin`alter table audit_log rename to audit_log_indisponivel`;
    let executou = false;
    try {
      await expect(
        comFalhaFechada(h.admin, () => {
          executou = true;
          return Promise.resolve("nao-deveria");
        }),
      ).rejects.toBeInstanceOf(TrilhaIndisponivelError);
      // O ponto inteiro: a operação não aconteceu. Executar e só depois falhar
      // deixaria o efeito colateral no mundo, sem registro nenhum.
      expect(executou).toBe(false);
    } finally {
      await h.admin`alter table audit_log_indisponivel rename to audit_log`;
    }
  });

  it("a sondagem devolve false — não lança — quando a trilha está fora", async () => {
    await h.admin`alter table audit_log rename to audit_log_indisponivel`;
    try {
      await expect(trilhaPodePersistir(h.admin)).resolves.toBe(false);
    } finally {
      await h.admin`alter table audit_log_indisponivel rename to audit_log`;
    }
  });

  it("a mensagem do erro descreve a REGRA, nunca o estado interno do banco", () => {
    const erro = new TrilhaIndisponivelError();
    expect(erro.message).not.toMatch(/relation|column|postgres|audit_log/i);
  });

  it("perder a permissão de escrita também fecha a operação", async () => {
    await h.admin`revoke insert on audit_log from netops_app`;
    try {
      await expect(comFalhaFechada(h.app, () => Promise.resolve("x"))).rejects.toBeInstanceOf(
        TrilhaIndisponivelError,
      );
    } finally {
      await h.admin`grant insert on audit_log to netops_app`;
    }
  });
});
