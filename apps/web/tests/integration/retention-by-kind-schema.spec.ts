import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T112 · Retenção por tipo de dado (FR-017, FR-018).
 *
 * A forma muda: uma linha por organização passa a ser uma linha por PAR
 * (organização, tipo). O que o banco precisa impor é o domínio dos tipos e a
 * recusa de `execution_record` — política sobre dado que não existe seria
 * expurgo sem sujeito.
 */
describe("retention_policy por tipo de dado", () => {
  let h: Harness;
  let org: string;

  beforeAll(async () => {
    h = await startHarness();
    const [o] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org T112', ${`org-t112-${Date.now()}`})
      returning id`;
    org = o!.id;
  }, 180_000);
  afterAll(async () => {
    await h?.stop();
  });

  const politica = (kind: string, dias = 90) =>
    h.admin`insert into retention_policy (org_id, scope_kind, retention_days)
            values (${org}, ${kind}, ${dias})`;

  it.each(["audit_event", "session", "alert"])("aceita o tipo %s", async (kind) => {
    await expect(politica(kind)).resolves.toBeDefined();
  });

  it("recusa execution_record: a entidade nasce no Incremento 2", async () => {
    // A rota devolve código próprio (T163), mas a recusa precisa existir no
    // banco — para que não dependa de disciplina de quem chama.
    await expect(politica("execution_record")).rejects.toThrow();
  });

  it("recusa tipo desconhecido", async () => {
    await expect(politica("qualquer_coisa")).rejects.toThrow();
  });

  it("a mesma organização tem prazos distintos por tipo, ao mesmo tempo", async () => {
    const [linha] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from retention_policy where org_id = ${org}`;
    expect(linha?.n).toBeGreaterThanOrEqual(3);
  });

  it("a chave primária é o PAR (org_id, scope_kind)", async () => {
    const colunas = await h.admin<{ attname: string }[]>`
      select a.attname
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
       where i.indrelid = 'retention_policy'::regclass and i.indisprimary
       order by a.attname`;
    expect(colunas.map((c) => c.attname)).toEqual(["org_id", "scope_kind"]);
  });

  it("recusa duplicata do mesmo par", async () => {
    await expect(politica("session", 30)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("scope_kind não tem mais DEFAULT: quem escreve declara sobre o quê", async () => {
    // Com mais de um tipo possível, um default faria INSERT sem scope_kind
    // gravar política de trilha por acidente.
    const [linha] = await h.admin<{ column_default: string | null }[]>`
      select column_default from information_schema.columns
       where table_name = 'retention_policy' and column_name = 'scope_kind'`;
    expect(linha?.column_default).toBeNull();
  });

  it("a RLS continua isolando por organização depois da troca de chave", async () => {
    // Trocar chave primária é o tipo de mudança que derruba política de RLS sem
    // que ninguém perceba.
    const [outra] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Outra T112', ${`outra-t112-${Date.now()}`})
      returning id`;
    await h.admin`insert into retention_policy (org_id, scope_kind, retention_days)
                  values (${outra!.id}, 'audit_event', 365)`;

    const vistas = await h.app.begin(async (tx) => {
      await tx`select set_config('app.current_org', ${org}, true)`;
      return tx<{ org_id: string }[]>`select org_id from retention_policy`;
    });
    expect(vistas.every((v) => v.org_id === org)).toBe(true);
    expect(vistas.some((v) => v.org_id === outra!.id)).toBe(false);
  });
});
