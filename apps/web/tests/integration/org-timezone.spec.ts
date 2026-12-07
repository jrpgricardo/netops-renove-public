import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";

/**
 * T110 · Fuso horário da organização (FR-041, ADR-0012).
 *
 * O que importa aqui não é que a coluna exista — é que o BANCO recuse fuso
 * inválido, com código próprio. Validação que vive só na aplicação deixa a
 * coluna aceitar qualquer texto por SQL direto, e a janela 8x5 passaria a ser
 * calculada sobre um dado que ninguém garantiu.
 */
describe("fuso horário da organização", () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
  }, 180_000);
  afterAll(async () => {
    await h?.stop();
  });

  // `slug` é obrigatório em `organization` desde o 1A.1; único por rodada para
  // que um teste não derrube o outro.
  let n = 0;
  const criarOrg = (tz?: string) => {
    const slug = `org-tz-${++n}-${Date.now()}`;
    return tz === undefined
      ? h.admin`insert into organization (name, slug) values (${slug}, ${slug}) returning timezone`
      : h.admin`insert into organization (name, slug, timezone) values (${slug}, ${slug}, ${tz}) returning timezone`;
  };

  it("organizações existentes e novas recebem o padrão America/Sao_Paulo", async () => {
    const [linha] = await criarOrg();
    expect(linha?.timezone).toBe("America/Sao_Paulo");

    // A migração roda sobre uma base que já tinha organizações no 1A.1: nenhuma
    // pode ter ficado com fuso nulo.
    const [nulos] = await h.admin<{ n: number }[]>`
      select count(*)::int as n from organization where timezone is null`;
    expect(nulos?.n).toBe(0);
  });

  it("aceita identificador IANA reconhecido", async () => {
    const [linha] = await criarOrg("Europe/Lisbon");
    expect(linha?.timezone).toBe("Europe/Lisbon");
  });

  it("recusa fuso inválido com código próprio, não com erro interno", async () => {
    // Quem recebe a recusa precisa saber o que corrigir. Um erro genérico
    // mandaria o operador para o diagnóstico errado.
    await expect(criarOrg("Marte/Olympus")).rejects.toMatchObject({
      code: "22023",
      message: expect.stringContaining("fuso_horario_invalido") as unknown as string,
    });
  });

  it("recusa deslocamento fixo: IANA resolve horário de verão, -03:00 não", async () => {
    await expect(criarOrg("-03:00")).rejects.toThrow(/fuso_horario_invalido/);
  });

  it("recusa fuso inválido também em UPDATE", async () => {
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org para atualizar', ${`org-upd-${Date.now()}`}) returning id`;
    await expect(
      h.admin`update organization set timezone = 'Nao/Existe' where id = ${org!.id}`,
    ).rejects.toThrow(/fuso_horario_invalido/);
  });

  it("não recusa UPDATE que não toca no fuso", async () => {
    // Uma organização existente não pode ser bloqueada por uma mudança na base
    // de fusos do sistema que ela não causou.
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org intacta', ${`org-int-${Date.now()}`}) returning id`;
    await expect(
      h.admin`update organization set name = 'Org renomeada' where id = ${org!.id}`,
    ).resolves.toBeDefined();
  });

  it("a coluna é NOT NULL", async () => {
    const [org] = await h.admin<{ id: string }[]>`
      insert into organization (name, slug) values ('Org nao nula', ${`org-nn-${Date.now()}`}) returning id`;
    await expect(
      h.admin`update organization set timezone = null where id = ${org!.id}`,
    ).rejects.toThrow();
  });
});
