import { describe, it, expect } from "vitest";
// Módulo JS compartilhado com `server-mtls.mjs`, que roda fora do bundle do Next.
import { normalizarDnRfc2253, normalizarImpressao } from "@/lib/identity/dn.mjs";

/**
 * B-011 · A forma do DN apresentado precisa bater com a registrada.
 *
 * O risco estava anotado desde T131 e foi **medido** na VM homologada em
 * 2026-08-29, com a PKI da instalação: `openssl -nameopt RFC2253` produz
 * `CN=worker,OU=Servico,O=NetOps`, e o `X509Certificate` do Node produz
 * `O=NetOps\nOU=Servico\nCN=worker`. Sem conversão, a fronteira recusa
 * certificado **válido** dizendo `identidade_desconhecida` — e manda quem
 * investiga procurar um registro que existe.
 */
describe("normalização do DN para RFC 2253", () => {
  it("inverte a ordem dos RDNs e troca a quebra de linha por vírgula", () => {
    expect(normalizarDnRfc2253("O=NetOps\nOU=Servico\nCN=worker")).toBe(
      "CN=worker,OU=Servico,O=NetOps",
    );
  });

  it("produz exatamente o que o script de registro extrai do certificado", () => {
    // Valores reais da PKI emitida na VM em 2026-08-29.
    const doNode = "O=NetOps\nOU=Servico\nCN=web";
    const doOpenssl = "CN=web,OU=Servico,O=NetOps";
    expect(normalizarDnRfc2253(doNode)).toBe(doOpenssl);
  });

  it("ignora linha vazia e espaço em volta", () => {
    expect(normalizarDnRfc2253("  O=NetOps  \n\n CN=worker \n")).toBe("CN=worker,O=NetOps");
  });

  it("um DN de um RDN só atravessa inalterado", () => {
    expect(normalizarDnRfc2253("CN=worker")).toBe("CN=worker");
  });

  it("ausência não vira `undefined` em texto", () => {
    // O JSDoc declara `string`, mas quem chama é um servidor a receber dados de
    // socket: se o certificado vier sem `subject`, o resultado precisa ser vazio
    // — e vazio nunca casa com um `subject_dn` registrado.
    const chamar = normalizarDnRfc2253 as (v: unknown) => string;
    expect(chamar(undefined)).toBe("");
    expect(chamar(null)).toBe("");
  });

  it("a impressão perde os dois-pontos e vira minúscula", () => {
    expect(normalizarImpressao("79:7B:41:2F:C4")).toBe("797b412fc4");
  });

  it("impressão já normalizada é idempotente", () => {
    expect(normalizarImpressao(normalizarImpressao("AA:BB"))).toBe("aabb");
  });
});

describe("tíquete de identidade do canal mTLS", () => {
  it("o tíquete só vale uma vez", async () => {
    const { emitirTicket, identidadeDoSocket, CABECALHO_TICKET } = await import(
      "@/lib/identity/mtls-context.js"
    );
    const identidade = { subjectDn: "CN=worker,OU=Servico,O=NetOps", fingerprintSha256: "ab" };
    const ticket = emitirTicket(identidade);

    const pedido = new Request("https://web:3443/api/internal/x", {
      headers: { [CABECALHO_TICKET]: ticket },
    });
    expect(identidadeDoSocket(pedido)).toEqual(identidade);

    // Relido, um tíquete seria credencial reutilizável — o oposto do handshake.
    const repetido = new Request("https://web:3443/api/internal/x", {
      headers: { [CABECALHO_TICKET]: ticket },
    });
    expect(identidadeDoSocket(repetido)).toBeNull();
  });

  it("tíquete inventado pelo cliente não vira identidade", async () => {
    const { identidadeDoSocket, CABECALHO_TICKET } = await import(
      "@/lib/identity/mtls-context.js"
    );
    const forjado = new Request("https://web:3443/api/internal/x", {
      headers: { [CABECALHO_TICKET]: crypto.randomUUID() },
    });
    expect(identidadeDoSocket(forjado)).toBeNull();
  });

  it("sem cabeçalho não há identidade", async () => {
    const { identidadeDoSocket } = await import("@/lib/identity/mtls-context.js");
    expect(identidadeDoSocket(new Request("https://web:3443/api/internal/x"))).toBeNull();
  });
});
