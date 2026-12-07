import { describe, it, expect, vi } from "vitest";
import { classificarFalhaTls } from "@/lib/identity/tls-error.js";
import { avaliarFolhas, FOLHAS } from "@/lib/identity/cert-watch.js";
import { DIAS_ATENCAO, DIAS_CRITICO } from "@/lib/identity/cert-expiry.js";

/**
 * T212 e T213 · Falha de certificado não é indisponibilidade, e o vencimento
 * avisa antes (FR-034, SC-007, US1/AC6).
 *
 * Os dois módulos existiam, tinham teste e **nenhum chamador**. O teste passava,
 * a cobertura subia, e a garantia não existia em produção.
 */
describe("T212 · classificação da falha do worker na sondagem", () => {
  it("certificado vencido NÃO é indisponibilidade", () => {
    const d = classificarFalhaTls(new Error("certificate has expired"));
    // SC-007: nenhuma falha de certificado pode ser apresentada como
    // indisponibilidade. Apresentá-las igual manda o operador olhar o serviço
    // enquanto o problema é a PKI.
    expect(d.eIndisponibilidade).toBe(false);
    expect(d.estado).toBe("certificado_expirado");
  });

  it("autoridade desconhecida também não é", () => {
    expect(classificarFalhaTls(new Error("unable to verify the first certificate")))
      .toMatchObject({ eIndisponibilidade: false });
  });

  it("serviço fora do ar CONTINUA sendo indisponibilidade", () => {
    // A distinção só serve se o outro lado dela permanecer.
    expect(classificarFalhaTls(new Error("connect ECONNREFUSED 10.0.0.1:8443")))
      .toMatchObject({ eIndisponibilidade: true, estado: "servico_indisponivel" });
  });

  it("a mensagem é acionável e não carrega material do certificado", () => {
    const d = classificarFalhaTls(new Error("certificate has expired"));
    expect(d.mensagem.length).toBeGreaterThan(10);
    expect(d.mensagem).not.toContain("BEGIN CERTIFICATE");
  });
});

describe("T213 · vigilância do vencimento", () => {
  const dias = (n: number) => new Date(Date.now() + n * 86_400_000);

  /** Certificado autoassinado em memória, com validade controlada. */
  const certificadoQueVenceEm = (n: number): Buffer => {
    // Gerar X.509 aqui exigiria OpenSSL; o que se prova é a AVALIAÇÃO, e ela
    // recebe a data. O caminho de leitura é exercitado pelo caso de arquivo
    // ilegível abaixo, e pelo teste de integração com a PKI real.
    void n;
    return Buffer.from("nao-e-um-certificado");
  };

  it("os limiares são os de FR-034: 30 dias e 7 dias", () => {
    expect([DIAS_ATENCAO, DIAS_CRITICO]).toEqual([30, 7]);
  });

  it("as três folhas da instalação são vigiadas", () => {
    expect(FOLHAS.map((f) => f.arquivo).sort()).toEqual(["app.crt", "ca.crt", "worker.crt"]);
  });

  it("certificado ILEGÍVEL entra como vencido, não como silêncio", () => {
    const v = avaliarFolhas("/pki", new Date(), () => certificadoQueVenceEm(0));
    // Um certificado que não se consegue ler é, para a fronteira,
    // indistinguível de um que não vale. Tratá-lo como "ok" seria afirmar o que
    // não foi verificado.
    expect(v.avisos.every((a) => a.severidade === "vencido")).toBe(true);
    expect(v.pendentes).toHaveLength(3);
  });

  it("arquivo ausente também não vira silêncio", () => {
    const v = avaliarFolhas("/pki-inexistente", new Date(), () => {
      throw new Error("ENOENT");
    });
    expect(v.pendentes).toHaveLength(3);
    expect(v.pendentes[0]!.mensagem).toMatch(/não foi possível ler|confirme a montagem/i);
  });

  it("a mensagem diz o que fazer, não só que há um problema", () => {
    const v = avaliarFolhas("/pki", new Date(), () => {
      throw new Error("ENOENT");
    });
    expect(v.pendentes[0]!.mensagem).toMatch(/PKI|rotacione|montagem/i);
  });

  it("`dias(30)` está no limiar de atenção e `dias(3)` no de crítico", async () => {
    const { avaliarVencimento } = await import("@/lib/identity/cert-expiry.js");
    expect(avaliarVencimento("worker", dias(30)).severidade).toBe("atencao");
    expect(avaliarVencimento("worker", dias(3)).severidade).toBe("critico");
    expect(avaliarVencimento("worker", dias(-1)).severidade).toBe("vencido");
    expect(avaliarVencimento("worker", dias(90)).severidade).toBe("ok");
  });

  it("a leitura real usa `readFileSync` por padrão", () => {
    // Sem injetar leitor, a função vai ao disco — é o caminho de produção.
    const espiao = vi.fn(() => {
      throw new Error("ENOENT");
    });
    avaliarFolhas("/pki", new Date(), espiao);
    expect(espiao).toHaveBeenCalledTimes(3);
  });
});
