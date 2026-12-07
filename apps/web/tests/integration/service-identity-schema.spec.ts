import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T109 · Esquema de `service_identity` (FR-033, SR-005, ADR-0010).
 *
 * Três propriedades que o desenho promete e que só valem se o banco as impuser:
 * a tabela não pertence a tenant, a aplicação apenas LÊ, e revogação é estado
 * coerente com data. As duas primeiras são ausências — e ausência é o tipo de
 * garantia que se perde numa refatoração sem que nada falhe, a menos que exista
 * teste apontando para ela.
 */
describe("esquema de service_identity", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  }, 180_000);
  afterAll(async () => {
    await h?.stop();
  });

  it("não tem org_id: identidade de serviço é da instalação, não de um tenant", async () => {
    const [linha] = await h.admin<{ existe: boolean }[]>`
      select exists(
        select 1 from information_schema.columns
         where table_name = 'service_identity' and column_name = 'org_id'
      ) as existe`;
    expect(linha?.existe).toBe(false);
  });

  it("não está sob RLS, e isso é decisão registrada na tabela", async () => {
    const [linha] = await h.admin<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where relname = 'service_identity'`;
    expect(linha?.relrowsecurity).toBe(false);

    const [c] = await h.admin<{ obj_description: string | null }[]>`
      select obj_description('service_identity'::regclass, 'pg_class')`;
    expect(c?.obj_description ?? "").toMatch(/sem RLS/i);
  });

  it("a aplicação lê", async () => {
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions)
      values ('worker-1', 'CN=worker,O=NetOps', 'AA:BB', array['preflight.run'])`;
    const linhas = await h.app<{ name: string }[]>`select name from service_identity`;
    expect(linhas.map((l) => l.name)).toContain("worker-1");
  });

  it.each([
    ["inserir", (sql: Harness["app"]) => sql`
      insert into service_identity (name, subject_dn, fingerprint_sha256)
      values ('intrusa', 'CN=intrusa', 'CC:DD')`],
    ["atualizar", (sql: Harness["app"]) => sql`
      update service_identity set status = 'revogada'`],
    ["remover", (sql: Harness["app"]) => sql`delete from service_identity`],
  ])("a aplicação NÃO pode %s: registrar identidade é ato administrativo", async (_rotulo, op) => {
    // Se a aplicação pudesse cadastrar a identidade que ela mesma verifica, a
    // verificação deixaria de significar alguma coisa.
    await expect(op(h.app)).rejects.toThrow(/permission denied|permissão negada/i);
  });

  it("recusa status fora do domínio", async () => {
    await expect(h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, status)
      values ('x', 'CN=x', 'EE:FF', 'suspensa')`).rejects.toThrow();
  });

  it("exige coerência entre status revogada e data de revogação", async () => {
    await expect(h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, status)
      values ('y', 'CN=y', '11:22', 'revogada')`).rejects.toThrow();

    await expect(h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, revoked_at)
      values ('z', 'CN=z', '33:44', now())`).rejects.toThrow();
  });

  it("aceita rotação de certificado: a impressão muda, a identidade permanece", async () => {
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256)
      values ('rotativa', 'CN=rotativa', '55:66')`;
    await h.admin`
      update service_identity set fingerprint_sha256 = '77:88' where name = 'rotativa'`;
    const [linha] = await h.admin<{ fingerprint_sha256: string }[]>`
      select fingerprint_sha256 from service_identity where name = 'rotativa'`;
    expect(linha?.fingerprint_sha256).toBe("77:88");
  });
});
