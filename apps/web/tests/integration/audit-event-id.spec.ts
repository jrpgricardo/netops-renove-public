import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T111 · Identidade e integridade do evento externo (FR-021, ADR-0013).
 *
 * O que se prova aqui é a diferença entre REENVIO e CONFLITO. Sem ela, o índice
 * único rejeitaria a segunda gravação e a ingestão a reportaria como duplicata:
 * o worker leria "recebi, já tinha" e removeria da fila um evento que nunca foi
 * gravado.
 */
describe("audit_log: event_id, payload_hash e payload_schema_version", () => {
  let h: Harness;
  let org: string;
  let env: string;

  type Campos = {
    action?: string; outcome?: string;
    event_id?: string | null; payload_hash?: string | null; payload_schema_version?: string | null;
  };

  // SQL explícito em vez do helper de objeto: `retention_until` é timestamptz e
  // o driver recusa a string 'infinity' vinda de um parâmetro. Aqui ela é
  // literal, como nas migrações.
  const inserir = (c: Campos) =>
    h.admin`
      insert into audit_log
        (org_id, environment_id, action, outcome, correlation_id, retention_until,
         event_id, payload_hash, payload_schema_version)
      values
        (${org}, ${env}, ${c.action ?? "worker.identity_rejected"}, ${c.outcome ?? "negado"},
         ${`c-${Math.random()}`}, 'infinity',
         ${c.event_id ?? null}, ${c.payload_hash ?? null}, ${c.payload_schema_version ?? null})`;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org T111', ${`org-t111-${Date.now()}`})
      returning id`;
    org = o!.id;
    // O par completo, desde 0016: evento de tenant sem ambiente é meio escopo, e
    // meio escopo é linha que ninguém enxerga — o banco recusa.
    const [e] = await h.admin<{ id: string }[]>`
      insert into environment (org_id, name, slug) values (${org}, 'prod', 'prod')
      returning id`;
    env = e!.id;
  }, 180_000);
  afterAll(async () => {
    await h?.stop();
  });

  it("evento da aplicação grava os três campos nulos", async () => {
    await inserir({ action: "user.create", outcome: "sucesso" });
    const [linha] = await h.admin<{ event_id: string | null }[]>`
      select event_id from audit_log where action = 'user.create' limit 1`;
    expect(linha?.event_id).toBeNull();
  });

  it("evento externo grava os três campos", async () => {
    const id = `01930000-0000-7000-8000-${Date.now().toString().slice(-12)}`;
    await inserir({ event_id: id, payload_hash: "ab".repeat(32), payload_schema_version: "1" });
    const [linha] = await h.admin<{ payload_hash: string }[]>`
      select payload_hash from audit_log where event_id = ${id}`;
    expect(linha?.payload_hash).toBe("ab".repeat(32));
  });

  it.each([
    ["só event_id", { event_id: "e-1" }],
    ["só hash", { payload_hash: "cd".repeat(32) }],
    ["event_id sem versão", { event_id: "e-2", payload_hash: "ef".repeat(32) }],
  ])("recusa preenchimento parcial: %s", async (_r, campos) => {
    // Meio preenchido é estado que ADR-0013 não prevê: um evento com event_id e
    // sem hash passaria por reenvio sem que nada confirme que é o mesmo evento.
    await expect(inserir(campos)).rejects.toThrow();
  });

  it("recusa event_id repetido — é o que torna o reenvio inócuo", async () => {
    const id = `01930000-0000-7000-8001-${Date.now().toString().slice(-12)}`;
    const campos = { event_id: id, payload_hash: "11".repeat(32), payload_schema_version: "1" };
    await inserir(campos);
    await expect(inserir(campos)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("permite muitos eventos da aplicação com event_id nulo", async () => {
    // O índice é único, mas parcial: nulo não colide com nulo.
    await inserir({ action: "auth.login", outcome: "sucesso" });
    await inserir({ action: "auth.login", outcome: "sucesso" });
    const [linha] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'auth.login'`;
    expect(linha?.n).toBe(2);
  });

  it("o índice é parcial: não indexa as linhas da aplicação", async () => {
    const [linha] = await h.admin<{ indexdef: string }[]>`
      select indexdef from pg_indexes where indexname = 'audit_log_event_id_uk'`;
    expect(linha?.indexdef).toMatch(/UNIQUE/);
    expect(linha?.indexdef).toMatch(/WHERE \(event_id IS NOT NULL\)/);
  });

  it("a trilha continua somente-adição para a aplicação", async () => {
    // ADD COLUMN não revoga privilégio, e um GRANT largo aqui desfaria FR-014.
    for (const priv of ["UPDATE", "DELETE"] as const) {
      const [linha] = await h.admin<{ tem: boolean }[]>`
        select has_table_privilege('netops_app', 'audit_log', ${priv}) as tem`;
      expect(linha?.tem, `netops_app não pode ter ${priv} em audit_log`).toBe(false);
    }
  });
});
