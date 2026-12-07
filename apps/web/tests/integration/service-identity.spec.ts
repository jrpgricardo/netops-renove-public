import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startHarness, type Harness } from "../support/containers.js";
import { verifyServiceIdentity, normalizarImpressao } from "../../lib/identity/verify.js";

/**
 * T126 · Verificação de identidade de serviço (FR-033, SR-005).
 *
 * Quatro desfechos, e a distinção entre eles é o ponto: confundir "revogada"
 * com "desconhecida" manda quem investiga para o lugar errado — a primeira pede
 * uma identidade nova, a segunda pede o registro que faltou (T119).
 *
 * A verificação acontece na APLICAÇÃO, contra o banco. O worker não faz isso:
 * a tabela vive no PostgreSQL e FR-019 o proíbe de acessá-lo (ADR-0010).
 */
describe("verificação de identidade de serviço", () => {
  let h: Harness;

  const DN_ATIVA = "CN=worker,O=NetOps,OU=Servico";
  const DN_REVOGADA = "CN=worker-antigo,O=NetOps,OU=Servico";
  const IMPRESSAO = "AA:BB:CC:DD:EE:FF:00:11";

  const verificar = (dn: string, impressao: string, acao: string) =>
    h.app.begin((tx) => verifyServiceIdentity(tx, { subjectDn: dn, fingerprintSha256: impressao }, acao));

  beforeAll(async () => {
    h = await startHarness();
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions)
      values ('worker-1', ${DN_ATIVA}, ${IMPRESSAO}, array['preflight.run','audit.ingest'])`;
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions, status, revoked_at)
      values ('worker-antigo', ${DN_REVOGADA}, 'FF:EE:DD', array['audit.ingest'], 'revogada', now())`;
  }, 180_000);
  afterAll(async () => h?.stop());

  it("identidade RECONHECIDA e autorizada passa, com as ações que ela tem", async () => {
    const r = await verificar(DN_ATIVA, IMPRESSAO, "audit.ingest");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.name).toBe("worker-1");
    // A claim carrega as ações da IDENTIDADE, não perfil de usuário.
    expect(r.authorizedActions).toEqual(["preflight.run", "audit.ingest"]);
  });

  it("identidade DESCONHECIDA é recusada com motivo próprio", async () => {
    // Emitir o certificado não basta: sem linha na tabela, a fronteira recusa
    // tudo — corretamente, e o motivo precisa dizer que falta o registro.
    const r = await verificar("CN=nunca-registrado,O=NetOps", IMPRESSAO, "audit.ingest");
    expect(r).toEqual({ ok: false, reason: "identidade_desconhecida" });
  });

  it("identidade REVOGADA é recusada, e não como desconhecida", async () => {
    const r = await verificar(DN_REVOGADA, "FF:EE:DD", "audit.ingest");
    expect(r).toEqual({ ok: false, reason: "identidade_revogada" });
  });

  it("revogada com certificado NOVO continua revogada, não 'impressão divergente'", async () => {
    // A ordem das checagens importa: quem revogou quer saber que está revogada,
    // não que a impressão mudou.
    const r = await verificar(DN_REVOGADA, "11:22:33", "audit.ingest");
    expect(r).toEqual({ ok: false, reason: "identidade_revogada" });
  });

  it("impressão DIVERGENTE é recusada — certificado trocado sem rotação registrada", async () => {
    const r = await verificar(DN_ATIVA, "99:88:77", "audit.ingest");
    expect(r).toEqual({ ok: false, reason: "impressao_divergente" });
  });

  it("ação NÃO AUTORIZADA é recusada, ainda que a identidade seja válida", async () => {
    // Mínimo privilégio: reconhecer não é autorizar a tudo.
    const r = await verificar(DN_ATIVA, IMPRESSAO, "webhook.manage");
    expect(r).toEqual({ ok: false, reason: "acao_nao_autorizada" });
  });

  it.each([
    ["minúsculas", "aa:bb:cc:dd:ee:ff:00:11"],
    ["sem separador", "AABBCCDDEEFF0011"],
    ["com espaços", "AA BB CC DD EE FF 00 11"],
  ])("a impressão é comparada normalizada: %s", async (_r, variacao) => {
    // Impressões chegam de fontes diferentes e divergem em caixa e separador.
    // Compará-las cruas recusaria certificado válido, com uma mensagem que
    // ninguém consegue diagnosticar.
    const r = await verificar(DN_ATIVA, variacao, "audit.ingest");
    expect(r.ok, `variação ${variacao} deveria ser aceita`).toBe(true);
  });

  it("a recusa é DEVOLVIDA, nunca lançada", async () => {
    // Recusa de identidade é evento de segurança e precisa sobreviver à
    // resposta: lançar faria o rollback levar o registro junto, justamente no
    // caso que mais importa.
    await expect(verificar("CN=inexistente", "00:00", "audit.ingest")).resolves.toMatchObject({ ok: false });
  });

  it("NÃO usa cache: revogar vale na chamada seguinte", async () => {
    await h.admin`
      insert into service_identity (name, subject_dn, fingerprint_sha256, authorized_actions)
      values ('efemera', 'CN=efemera', '01:02', array['audit.ingest'])`;
    expect((await verificar("CN=efemera", "01:02", "audit.ingest")).ok).toBe(true);

    await h.admin`
      update service_identity set status = 'revogada', revoked_at = now() where name = 'efemera'`;
    // Uma identidade revogada às 10h não pode continuar passando às 10h05.
    expect(await verificar("CN=efemera", "01:02", "audit.ingest"))
      .toEqual({ ok: false, reason: "identidade_revogada" });
  });

  it("a aplicação LÊ a tabela, mas continua sem poder escrevê-la", async () => {
    // É o que dá sentido à verificação: se ela pudesse cadastrar a identidade
    // que verifica, verificar não significaria nada.
    await expect(
      h.app`insert into service_identity (name, subject_dn, fingerprint_sha256)
            values ('forjada', 'CN=forjada', 'FF')`,
    ).rejects.toThrow(/permission denied|permissão negada/i);
  });

  it("normalizarImpressao descarta tudo que não é hexadecimal", () => {
    expect(normalizarImpressao("AA:BB cc-DD")).toBe("aabbccdd");
    expect(normalizarImpressao("")).toBe("");
  });
});
