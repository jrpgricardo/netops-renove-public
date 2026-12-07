import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createPublicKey, verify as verificarAssinatura } from "node:crypto";
import { startVault, type VaultHarness } from "../support/vault.js";
import { TransitSigner } from "../../lib/identity/transit.js";
import { emitirClaim } from "../../lib/identity/claim.js";

/**
 * T121 · Assinatura da claim pelo Transit REAL (FR-033, SR-008, ADR-0010).
 *
 * O que este arquivo prova, e nenhum duplo provaria: **a chave privada não sai
 * do cofre**. A exportação é recusada pelo próprio OpenBao, porque a chave é
 * criada sem `exportable` — propriedade imutável. A garantia não depende da
 * política estar certa nem de alguém se lembrar dela.
 *
 * O cofre também é quem responde se a política versionada do repositório
 * permite assinar sem permitir exportar: o harness carrega
 * `deploy/compose/openbao/policies/netops-app.hcl`, não uma cópia de teste.
 */
const KEY = "netops-claim";

const IDENTIDADE = {
  ok: true as const,
  id: "id-1",
  name: "worker-1",
  authorizedActions: ["preflight.run"] as const,
};

describe("assinatura da claim pelo Transit", () => {
  let v: VaultHarness;
  let signer: TransitSigner;

  const api = (method: string, path: string, body?: unknown, token?: string) =>
    fetch(`${v.addr}/v1/${path}`, {
      method,
      headers: {
        "X-Vault-Token": token ?? v.rootToken,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  beforeAll(async () => {
    v = await startVault();
    await api("POST", "sys/mounts/transit", { type: "transit" });
    // Sem `exportable` e sem backup em texto claro — as duas propriedades são
    // IMUTÁVEIS: uma chave criada assim nunca se torna exportável depois.
    await api("POST", `transit/keys/${KEY}`, {
      type: "ed25519",
      exportable: false,
      allow_plaintext_backup: false,
    });
    signer = new TransitSigner(v.addr, v.appToken, KEY);
  }, 240_000);

  afterAll(async () => v?.stop());

  /** Lê a chave pública de uma versão. Público não é segredo. */
  const publicaDaVersao = async (versao: number): Promise<Buffer> => {
    const r = await api("GET", `transit/keys/${KEY}`);
    const j = (await r.json()) as { data: { keys: Record<string, { public_key: string }> } };
    return Buffer.from(j.data.keys[String(versao)]!.public_key, "base64");
  };

  it("A CHAVE PRIVADA NÃO SAI DO COFRE — exportação recusada", async () => {
    // A garantia central deste bloco. Vale inclusive com token root: a recusa
    // vem da propriedade da chave, não da política.
    const r = await api("GET", `transit/export/signing-key/${KEY}`);
    expect(r.ok, "o cofre não pode entregar a chave privada").toBe(false);
    expect([400, 403]).toContain(r.status);
  });

  it("a política versionada permite assinar e NEGA exportar", async () => {
    // Com o token da aplicação, não com root: é o papel real que a instalação
    // usa. Se o arquivo em deploy/ afrouxar, é aqui que aparece.
    const assinar = await api("POST", `transit/sign/${KEY}`, { input: "dGVzdGU=" }, v.appToken);
    expect(assinar.ok).toBe(true);

    const exportar = await api("GET", `transit/export/signing-key/${KEY}`, undefined, v.appToken);
    expect(exportar.ok).toBe(false);
  });

  it("emite uma claim que verifica contra a chave pública", async () => {
    const token = await emitirClaim(signer, IDENTIDADE, {
      audiencia: "netops-worker:inst-a",
      correlationId: "c-1",
    });
    const [cabecalho, corpo, assinatura] = token.split(".");

    const pub = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), await publicaDaVersao(1)]),
      format: "der",
      type: "spki",
    });
    const ok = verificarAssinatura(
      null,
      Buffer.from(`${cabecalho}.${corpo}`, "utf8"),
      pub,
      Buffer.from(assinatura!, "base64url"),
    );
    expect(ok, "a assinatura precisa fechar com a chave pública do cofre").toBe(true);
  });

  it("adulterar o corpo invalida a assinatura", async () => {
    const token = await emitirClaim(signer, IDENTIDADE, { audiencia: "a", correlationId: "c" });
    const [cabecalho, corpo, assinatura] = token.split(".");
    const alterado = JSON.parse(Buffer.from(corpo!, "base64url").toString()) as Record<string, unknown>;
    alterado["scope"] = { orgId: "outra", environmentId: "outro" };
    const novoCorpo = Buffer.from(JSON.stringify(alterado)).toString("base64url");

    const pub = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), await publicaDaVersao(1)]),
      format: "der",
      type: "spki",
    });
    const ok = verificarAssinatura(
      null,
      Buffer.from(`${cabecalho}.${novoCorpo}`, "utf8"),
      pub,
      Buffer.from(assinatura!, "base64url"),
    );
    expect(ok).toBe(false);
  });

  it("após rotação, o kid acompanha a versão nova e a antiga ainda verifica", async () => {
    const antes = await emitirClaim(signer, IDENTIDADE, { audiencia: "a", correlationId: "c" });
    const kidAntes = JSON.parse(Buffer.from(antes.split(".")[0]!, "base64url").toString()) as { kid: string };
    expect(kidAntes.kid).toBe("netops-claim:v1");

    await api("POST", `transit/keys/${KEY}/rotate`, {});
    signer.esquecerVersao();

    const depois = await emitirClaim(signer, IDENTIDADE, { audiencia: "a", correlationId: "c" });
    const kidDepois = JSON.parse(Buffer.from(depois.split(".")[0]!, "base64url").toString()) as { kid: string };
    expect(kidDepois.kid).toBe("netops-claim:v2");

    // A chave da versão anterior continua disponível: durante a janela de
    // rotação, um token de 30 s assinado com v1 ainda precisa validar.
    const pubV1 = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), await publicaDaVersao(1)]),
      format: "der",
      type: "spki",
    });
    const [c1, p1, s1] = antes.split(".");
    expect(
      verificarAssinatura(null, Buffer.from(`${c1}.${p1}`, "utf8"), pubV1, Buffer.from(s1!, "base64url")),
    ).toBe(true);
  });

  it("cofre inalcançável não emite claim — falha fechada", async () => {
    const morto = new TransitSigner("http://127.0.0.1:1", v.appToken, KEY, "transit", fetch, 500);
    await expect(emitirClaim(morto, IDENTIDADE, { audiencia: "a", correlationId: "c" }))
      .rejects.toMatchObject({ kind: "cofre_indisponivel" });
  });

  it("a trilha do cofre não registra leitura de valor de segredo (SC-009)", async () => {
    // Assinar não é ler: o Transit recebe bytes e devolve assinatura, e nada em
    // `secret/data/*` é tocado.
    await emitirClaim(signer, IDENTIDADE, { audiencia: "a", correlationId: "c" });
    const trilha = await v.auditLog();
    const leituras = trilha.filter((e) => {
      const s = JSON.stringify(e);
      return s.includes('"secret/data/') && s.includes('"read"');
    });
    expect(leituras).toEqual([]);
  });

  it("mede a latência da emissão, para a linha de base de FR-038", async () => {
    const amostras: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t = performance.now();
      await emitirClaim(signer, IDENTIDADE, { audiencia: "a", correlationId: `c-${i}` });
      amostras.push(performance.now() - t);
    }
    amostras.sort((a, b) => a - b);
    const p95 = amostras[Math.floor(amostras.length * 0.95) - 1]!;
    // Orçamento de FR-038 é 500 ms para a API inteira; a assinatura é uma
    // parcela dela. O número medido vai no NOME do teste — aparece em toda
    // execução, sem depender de log, e sem afrouxar a regra `no-console`.
    expect(p95, `p95 medido: ${p95.toFixed(1)} ms`).toBeLessThan(250);
  });
});
