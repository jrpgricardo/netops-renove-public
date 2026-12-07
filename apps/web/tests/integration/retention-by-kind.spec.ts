import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type postgres from "postgres";
import { startHarness, type Harness } from "../support/containers.js";
import {
  prazoVigente, definirPrazo, prevalece, exigirTipoAceito,
  TipoDeRetencaoInvalidoError, PADRAO_DIAS,
} from "@/lib/retention/policy.js";

/**
 * T151 · Retenção nunca encurta (FR-017, SR-009, SC-011).
 *
 * O caso que dá sentido a este arquivo é o do prazo MENOR. Se ele pudesse
 * prevalecer, bastaria escrever "1 dia" para fazer sumir o que a trilha
 * somente-adição existe para preservar — apagar por política, com aparência de
 * configuração legítima. Por isso o pedido menor não é gravado: gravar e
 * "escolher o maior na leitura" deixaria no banco um número que não vale.
 */
describe("retenção por tipo de dado: prevalece sempre o mais longo", () => {
  let h: Harness;
  let org: string;
  let env: string;

  const comEscopo = <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true),
                      set_config('app.current_env', ${env}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug, retention_days)
      values ('Org T151', ${`org-t151-${Date.now()}`}, 90) returning id`;
    org = o!.id;
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod') returning id`;
    env = e!.id;
  }, 180_000);
  afterAll(async () => { await h?.stop(); });

  it("sem política própria, vale o padrão da organização", async () => {
    const p = await comEscopo((tx) => prazoVigente(tx, "audit_event"));
    expect(p.retentionDays).toBe(PADRAO_DIAS);
    // A origem vem junto: quem decide sobre retenção precisa saber se está
    // lendo uma decisão ou um valor herdado.
    expect(p.origem).toMatch(/padrao/);
  });

  it("sobrescrita MAIOR prevalece e é gravada", async () => {
    const r = await comEscopo((tx) => definirPrazo(tx, "session", 365));
    expect(r.aplicado).toBe(true);
    expect(r.vigente.retentionDays).toBe(365);
    expect(r.vigente.origem).toBe("politica_da_organizacao");
  });

  it("sobrescrita MENOR não reduz — e não é gravada", async () => {
    const r = await comEscopo((tx) => definirPrazo(tx, "session", 7));
    expect(r.aplicado).toBe(false);
    expect(r.motivo).toBe("nunca_encurta");
    expect(r.vigente.retentionDays).toBe(365);

    // O banco não guarda o número recusado: a próxima leitura acreditaria nele.
    const [linha] = await h.admin<{ retention_days: number }[]>`
      select retention_days from retention_policy
       where org_id = ${org} and scope_kind = 'session'`;
    expect(linha!.retention_days).toBe(365);
  });

  it("prazo igual ao vigente também não é considerado aplicado", async () => {
    const r = await comEscopo((tx) => definirPrazo(tx, "session", 365));
    expect(r.aplicado).toBe(false);
    expect(r.vigente.retentionDays).toBe(365);
  });

  it("cada tipo tem prazo próprio: mexer em um não mexe no outro", async () => {
    await comEscopo((tx) => definirPrazo(tx, "alert", 180));
    const alerta = await comEscopo((tx) => prazoVigente(tx, "alert"));
    const sessao = await comEscopo((tx) => prazoVigente(tx, "session"));
    const trilha = await comEscopo((tx) => prazoVigente(tx, "audit_event"));
    expect([alerta.retentionDays, sessao.retentionDays, trilha.retentionDays]).toEqual([180, 365, 90]);
  });

  it("a escolha entre candidatos é sempre o maior", () => {
    expect(
      prevalece([
        { origem: "padrao_da_instalacao", dias: 90 },
        { origem: "politica_da_organizacao", dias: 30 },
        { origem: "padrao_da_organizacao", dias: 120 },
      ]).dias,
    ).toBe(120);
  });

  it("a leitura expõe os candidatos que concorreram", async () => {
    const p = await comEscopo((tx) => prazoVigente(tx, "session"));
    expect(p.candidatos.map((c) => c.origem).sort()).toEqual([
      "padrao_da_instalacao", "padrao_da_organizacao", "politica_da_organizacao",
    ]);
  });

  it("`execution_record` é recusado com código próprio, nunca como erro interno", () => {
    try {
      exigirTipoAceito("execution_record");
      expect.unreachable("deveria ter recusado");
    } catch (e) {
      expect(e).toBeInstanceOf(TipoDeRetencaoInvalidoError);
      expect((e as TipoDeRetencaoInvalidoError).code).toBe("tipo_de_retencao_invalido");
      // A mensagem descreve a regra e não ecoa o valor recebido (SR-014).
      expect((e as Error).message).not.toContain("execution_record");
    }
  });

  it("o banco também recusa `execution_record` — a rota não depende de disciplina", async () => {
    await expect(
      h.admin`
        insert into retention_policy (org_id, scope_kind, retention_days)
        values (${org}, 'execution_record', 30)`,
    ).rejects.toThrow(/retention_policy_scope_kind_check/);
  });

  it("a política de outra organização não é visível nem alcançável", async () => {
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org B', ${`org-b-${Date.now()}`})
      returning id`;
    await h.admin`
      insert into retention_policy (org_id, scope_kind, retention_days)
      values (${outra!.id}, 'session', 999)`;

    const p = await comEscopo((tx) => prazoVigente(tx, "session"));
    // 365, e não 999: a RLS filtra, e o `where org_id` que não está no módulo é
    // exatamente o ponto — filtro esquecido devolve vazio, nunca dado alheio.
    expect(p.retentionDays).toBe(365);
  });
});
