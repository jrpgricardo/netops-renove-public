import { describe, it, expect } from "vitest";
import { TransitSigner } from "@/lib/identity/transit.js";
import { VaultError } from "@/lib/vault/client.js";

/**
 * T121 · Classificação de falhas do Transit.
 *
 * A distinção entre `negado` e `indisponivel` não é cosmética: uma manda o
 * operador olhar a política do cofre, a outra manda olhar o serviço. Trocá-las
 * custa o tempo de quem está diagnosticando um incidente.
 */
const respostaFalsa = (status: number, corpo: unknown = {}): typeof fetch =>
  (() =>
    Promise.resolve({
      status,
      ok: status >= 200 && status < 300,
      json: () => Promise.resolve(corpo),
    })) as unknown as typeof fetch;

const signer = (f: typeof fetch) => new TransitSigner("http://cofre", "t", "netops-claim", "transit", f, 100);

describe("classificação de falhas do Transit", () => {
  it("403 é NEGADO — problema de política, não de disponibilidade", async () => {
    await expect(signer(respostaFalsa(403)).sign(Buffer.from("x")))
      .rejects.toMatchObject({ kind: "negado" });
  });

  it("404 é chave INEXISTENTE — erro de configuração", async () => {
    await expect(signer(respostaFalsa(404)).sign(Buffer.from("x")))
      .rejects.toMatchObject({ kind: "nao_encontrado" });
  });

  it("500 é INDISPONÍVEL", async () => {
    await expect(signer(respostaFalsa(503)).sign(Buffer.from("x")))
      .rejects.toMatchObject({ kind: "indisponivel" });
  });

  it("erro de rede é INDISPONÍVEL, não erro interno", async () => {
    const rede = (() => Promise.reject(new Error("ECONNREFUSED"))) as unknown as typeof fetch;
    await expect(signer(rede).sign(Buffer.from("x")))
      .rejects.toMatchObject({ kind: "indisponivel" });
  });

  it("resposta sem assinatura é INVÁLIDA — o cofre respondeu, mas não o esperado", async () => {
    await expect(signer(respostaFalsa(200, { data: {} })).sign(Buffer.from("x")))
      .rejects.toMatchObject({ kind: "invalido" });
  });

  it("devolve a assinatura quando o cofre responde", async () => {
    const f = respostaFalsa(200, { data: { signature: "vault:v1:AAA" } });
    await expect(signer(f).sign(Buffer.from("x"))).resolves.toBe("vault:v1:AAA");
  });

  it("memoriza a versão da chave entre chamadas", async () => {
    // Metadado público, e não a chave. Consultá-lo a cada emissão dobraria as
    // idas ao cofre no caminho quente por um dado que só muda em rotação.
    let chamadas = 0;
    const f = (() => {
      chamadas += 1;
      return Promise.resolve({
        status: 200, ok: true,
        json: () => Promise.resolve({ data: { latest_version: 3 } }),
      } as Response);
    }) as unknown as typeof fetch;

    const s = signer(f);
    expect(await s.latestVersion()).toBe(3);
    expect(await s.latestVersion()).toBe(3);
    expect(chamadas).toBe(1);

    s.esquecerVersao();
    await s.latestVersion();
    expect(chamadas).toBe(2);
  });

  it("versão ausente na resposta é INVÁLIDA", async () => {
    await expect(signer(respostaFalsa(200, { data: {} })).latestVersion())
      .rejects.toBeInstanceOf(VaultError);
  });

  it("NÃO existe função de leitura ou exportação de chave neste módulo", async () => {
    // A ausência é a propriedade, como em `lib/vault/client.ts`. Um caminho de
    // exportação que exista mas não seja chamado ainda é um caminho: basta
    // alguém precisar dele numa terça-feira apertada.
    const { readFile } = await import("node:fs/promises");
    const bruto = await readFile(new URL("../../lib/identity/transit.ts", import.meta.url), "utf8");
    // Comentários fora: o cabeçalho MENCIONA `transit/export/signing-key` para
    // explicar que o cofre o recusa. Mencionar não é usar, e um teste que não
    // distingue as duas coisas proíbe documentar a garantia.
    const codigo = bruto
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*"))
      .join("\n");
    for (const proibido of ["export/", "signing-key", "exportKey", "readKey", "privateKey"]) {
      expect(codigo, `transit.ts não pode USAR ${proibido}`).not.toContain(proibido);
    }
  });
});
