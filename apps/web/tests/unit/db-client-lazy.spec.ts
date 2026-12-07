import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * Inicialização preguiçosa do cliente de banco (decisão de 2026-08-27).
 *
 * Antes, `DATABASE_URL` era lida e o pool aberto no CORPO do módulo. `next build`
 * importa cada rota para coletar dados de página, então a imagem só podia ser
 * construída com a URL do banco presente — construir não é operar, e a fronteira
 * estava no lugar errado.
 *
 * Estes testes existem porque a propriedade é uma AUSÊNCIA: nada acontece na
 * importação. Ausência não falha sozinha quando alguém a desfaz; falha aqui.
 */
describe("cliente de banco com inicialização preguiçosa", () => {
  const original = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  });

  it("importa sem DATABASE_URL: é o que permite `next build` sem banco", async () => {
    delete process.env.DATABASE_URL;
    const mod = await import("@/lib/db/client.js");
    expect(typeof mod.getSql).toBe("function");
    expect(typeof mod.sql).toBe("function");
  });

  it("só falha no primeiro uso que exige banco, e com erro tipado", async () => {
    delete process.env.DATABASE_URL;
    const { getSql, ConfiguracaoAusenteError } = await import("@/lib/db/client.js");

    expect(() => getSql()).toThrow(ConfiguracaoAusenteError);
    try {
      getSql();
    } catch (e) {
      const erro = e as InstanceType<typeof ConfiguracaoAusenteError>;
      expect(erro.code).toBe("configuracao_ausente");
      expect(erro.variavel).toBe("DATABASE_URL");
      // A mensagem descreve a REGRA e nomeia o campo. Não há valor a vazar aqui
      // — e a forma segue a dos demais erros de configuração, para que o hábito
      // já esteja formado quando houver.
      expect(erro.message).toContain("DATABASE_URL");
      expect(erro.message).toMatch(/não está definida/i);
    }
  });

  it("o proxy também falha ao ser usado sem configuração, não ao ser importado", async () => {
    delete process.env.DATABASE_URL;
    const { sql, ConfiguracaoAusenteError } = await import("@/lib/db/client.js");
    // A importação acima já teria falhado no desenho antigo.
    expect(() => sql`select 1`).toThrow(ConfiguracaoAusenteError);
  });

  it("cria o pool uma vez só e o reaproveita", async () => {
    process.env.DATABASE_URL = "postgres://u:p@127.0.0.1:1/none";
    const { getSql } = await import("@/lib/db/client.js");
    // `postgres` não conecta na construção — só ao executar uma consulta —,
    // então isto não abre socket nenhum.
    expect(getSql()).toBe(getSql());
  });

  it("preserva o contrato de quem importa: template tag, begin, end, unsafe", async () => {
    process.env.DATABASE_URL = "postgres://u:p@127.0.0.1:1/none";
    const { sql } = await import("@/lib/db/client.js");
    // 14 módulos dependem desta superfície. O proxy adia a conexão; não muda o
    // contrato — e é essa diferença que este teste protege.
    expect(typeof sql.begin).toBe("function");
    expect(typeof sql.end).toBe("function");
    expect(typeof sql.unsafe).toBe("function");
    expect("begin" in sql).toBe(true);
  });

  it("closeSql permite reabrir depois", async () => {
    process.env.DATABASE_URL = "postgres://u:p@127.0.0.1:1/none";
    const { getSql, closeSql } = await import("@/lib/db/client.js");
    const primeiro = getSql();
    await closeSql();
    expect(getSql()).not.toBe(primeiro);
  });
});
