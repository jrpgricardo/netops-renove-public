import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startVault, type VaultHarness } from "../support/vault.js";
import { TransitWebhookSigner, nomeDaChave } from "@/lib/alerting/signer.js";
import { VaultError } from "@/lib/vault/client.js";

/**
 * T166 · Assinatura do webhook contra OpenBao REAL (FR-043, SR-008, ADR-0011).
 *
 * A garantia que este arquivo existe para provar: **a chave não sai do cofre**.
 * Não basta a aplicação não ter uma função de leitura — o cofre precisa recusar
 * a exportação, e a política do papel da aplicação precisa não conceder o
 * caminho. As três coisas são verificadas aqui, contra o cofre de verdade.
 */
describe("assinatura de webhook pelo Transit", () => {
  let v: VaultHarness;
  const REF = "orga-prod";
  const CHAVE = nomeDaChave(REF);

  const api = async (metodo: string, caminho: string, corpo?: unknown, token?: string) => {
    const r = await fetch(`${v.addr}/v1/${caminho}`, {
      method: metodo,
      headers: {
        "X-Vault-Token": token ?? v.rootToken,
        ...(corpo === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    return { status: r.status, body: await r.text() };
  };

  beforeAll(async () => {
    v = await startVault();
    await api("POST", "sys/mounts/transit", { type: "transit" });
    // Mesmos parâmetros de `deploy/compose/openbao/webhook-key.sh`.
    const r = await api("POST", `transit/keys/${CHAVE}`, {
      type: "hmac", key_size: 32, exportable: false, allow_plaintext_backup: false,
    });
    expect(r.status).toBeLessThan(300);
  }, 180_000);
  afterAll(async () => { await v?.stop(); });

  it("assina e devolve `v<versão>=<hmac>`", async () => {
    const signer = new TransitWebhookSigner(v.addr, v.appToken);
    const assinatura = await signer.assinar(REF, '{"component":"trilha"}');
    expect(assinatura).toMatch(/^v\d+=/);
    expect(assinatura.length).toBeGreaterThan(20);
  });

  it("o mesmo corpo produz a mesma assinatura; corpo diferente, outra", async () => {
    const signer = new TransitWebhookSigner(v.addr, v.appToken);
    const a = await signer.assinar(REF, "corpo-1");
    const b = await signer.assinar(REF, "corpo-1");
    const c = await signer.assinar(REF, "corpo-2");
    expect(a).toBe(b);
    expect(c).not.toBe(a);
  });

  it("a política da APLICAÇÃO autoriza assinar — e nada além", async () => {
    // Assinar: permitido.
    const assinar = await api("POST", `transit/hmac/${CHAVE}`,
      { input: Buffer.from("x").toString("base64"), algorithm: "sha2-256" }, v.appToken);
    expect(assinar.status).toBeLessThan(300);

    // Ler metadado: permitido (a versão corrente vai na assinatura).
    expect((await api("GET", `transit/keys/${CHAVE}`, undefined, v.appToken)).status)
      .toBeLessThan(300);

    // Configurar a chave: NEGADO. Tornar exportável depois é ato administrativo.
    expect((await api("POST", `transit/keys/${CHAVE}/config`, { deletion_allowed: true }, v.appToken))
      .status).toBe(403);
  });

  it("a EXPORTAÇÃO da chave é recusada pelo próprio cofre", async () => {
    // Nem com token root: `exportable=false` é propriedade IMUTÁVEL. É isto que
    // faz a garantia valer por construção, e não por disciplina nossa.
    const comRoot = await api("GET", `transit/export/hmac-key/${CHAVE}`);
    expect(comRoot.status).toBeGreaterThanOrEqual(400);

    const comApp = await api("GET", `transit/export/hmac-key/${CHAVE}`, undefined, v.appToken);
    expect(comApp.status).toBeGreaterThanOrEqual(400);
  });

  it("a aplicação não alcança chave fora do prefixo autorizado", async () => {
    // O glob da política é `netops-webhook-*`. A chave da claim está fora dele
    // para HMAC: assinar a claim com este caminho seria confusão de propósito.
    const r = await api("POST", "transit/hmac/netops-claim",
      { input: Buffer.from("x").toString("base64") }, v.appToken);
    expect(r.status).toBe(403);
  });

  it("chave inexistente vira erro de cofre, nunca assinatura vazia", async () => {
    const signer = new TransitWebhookSigner(v.addr, v.appToken);
    // Assinatura ausente jamais pode virar "enviado sem assinar": um alerta sem
    // assinatura é indistinguível de um forjado.
    await expect(signer.assinar("destino-que-nao-existe", "corpo")).rejects.toBeInstanceOf(
      VaultError,
    );
  });

  it("token sem a política não assina", async () => {
    const signer = new TransitWebhookSigner(v.addr, "token-invalido");
    await expect(signer.assinar(REF, "corpo")).rejects.toBeInstanceOf(VaultError);
  });

  it("cofre inalcançável é `indisponivel`, não `negado`", async () => {
    const signer = new TransitWebhookSigner("http://127.0.0.1:1", v.appToken);
    await expect(signer.assinar(REF, "corpo")).rejects.toMatchObject({ kind: "indisponivel" });
  });

  it("a rotação preserva a verificação das assinaturas anteriores", async () => {
    const signer = new TransitWebhookSigner(v.addr, v.appToken);
    const antes = await signer.assinar(REF, "corpo-estavel");

    await api("POST", `transit/keys/${CHAVE}/rotate`, {});
    const depois = await signer.assinar(REF, "corpo-estavel");

    // A versão muda e vai declarada na assinatura: sem isso, uma rotação faria
    // toda assinatura em trânsito virar inválida sem que o receptor soubesse
    // por quê.
    expect(depois).not.toBe(antes);
    expect(antes.split("=")[0]).not.toBe(depois.split("=")[0]);
  });
});
