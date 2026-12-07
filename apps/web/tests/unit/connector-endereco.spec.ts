import { describe, it, expect } from "vitest";
import { validarEndereco, ConectorInvalidoError, TIPOS } from "@/lib/connectors/registry.js";
import {
  lerAllowlistDeConector,
  validarDestinoDeConector,
} from "@/lib/connectors/allowlist.js";
import { ACAO_SUGERIDA, ROTULO_DE_ESTADO } from "@/lib/connectors/apresentacao.js";
import { ESTADOS } from "@/lib/connectors/check.js";

/**
 * T322/T327 · Validação de endereço, allowlist e apresentação (FR-027, FR-044).
 *
 * O que estes casos protegem: um endereço com credencial embutida gravaria
 * segredo em texto claro numa coluna comum — e a coluna não tem como saber que
 * aquilo é segredo.
 */
describe("endereço de conector", () => {
  const recusa = (url: string, motivo: string) => {
    try {
      validarEndereco(url);
      throw new Error(`aceitou o inaceitável: ${motivo}`);
    } catch (e) {
      expect(e).toBeInstanceOf(ConectorInvalidoError);
      expect((e as ConectorInvalidoError).motivo).toBe(motivo);
    }
  };

  it("aceita HTTPS limpo", () => {
    expect(() => validarEndereco("https://nautobot.cliente.test")).not.toThrow();
    expect(() => validarEndereco("https://nautobot.cliente.test:8443/base")).not.toThrow();
  });

  it("recusa senha embutida", () => recusa("https://u:s@host.test", "credencial_embutida"));

  it("recusa USUÁRIO embutido, mesmo sem senha", () => {
    // `https://admin@host/` já entrega o nome de usuário a quem observa a rede.
    recusa("https://admin@host.test", "credencial_embutida");
  });

  it("recusa token na query, em qualquer grafia", () => {
    for (const chave of ["token", "api_key", "apikey", "password", "secret", "access_token"]) {
      recusa(`https://host.test/?${chave}=x`, "token_na_query");
    }
  });

  it("recusa esquema não cifrado", () => recusa("http://host.test", "esquema_nao_https"));
  it("recusa URL ilegível", () => recusa("nao-e-url", "url_malformada"));

  it("um `@` no CAMINHO é legítimo e não é recusado", () => {
    // Recusá-lo barraria endereço válido. A verificação olha a autoridade.
    expect(() => validarEndereco("https://host.test/api/a@b")).not.toThrow();
  });

  it("os tipos são exatamente os dois do incremento", () => {
    expect([...TIPOS]).toEqual(["nautobot", "oxidized"]);
  });
});

describe("allowlist de destino de conector", () => {
  it("falha fechada: lista vazia recusa tudo", () => {
    expect(validarDestinoDeConector("https://qualquer.test", [])).toEqual({
      ok: false,
      motivo: "allowlist_vazia",
    });
  });

  it("casa por host exato", () => {
    expect(validarDestinoDeConector("https://a.test", ["a.test"])).toEqual({
      ok: true,
      host: "a.test",
    });
  });

  it("casa por sufixo declarado com ponto inicial", () => {
    expect(validarDestinoDeConector("https://n.cliente.test", [".cliente.test"]).ok).toBe(true);
  });

  it("NÃO casa por conter — `cliente.test.atacante.net` é recusado", () => {
    // A brecha que parece detalhe até alguém usá-la.
    expect(validarDestinoDeConector("https://cliente.test.atacante.net", [".cliente.test"])).toEqual(
      { ok: false, motivo: "host_fora_da_allowlist" },
    );
  });

  it("recusa esquema não cifrado e URL ilegível", () => {
    expect(validarDestinoDeConector("http://a.test", ["a.test"]).ok).toBe(false);
    expect(validarDestinoDeConector("nao-e-url", ["a.test"])).toEqual({
      ok: false,
      motivo: "url_malformada",
    });
  });

  it("lê a allowlist do ambiente, normalizando", () => {
    expect(lerAllowlistDeConector({ CONNECTOR_ALLOWLIST: " A.test , .B.test ,, " })).toEqual([
      "a.test",
      ".b.test",
    ]);
    // Ausente é lista vazia, e lista vazia recusa tudo.
    expect(lerAllowlistDeConector({})).toEqual([]);
  });

  it("é SEPARADA da allowlist de webhook", () => {
    // Uma diz para onde a plataforma manda um aviso; a outra, para onde ela
    // manda a credencial do cliente. Uni-las faria acrescentar um destino de
    // notificação abrir, sem ninguém perceber, um destino para segredo.
    expect(lerAllowlistDeConector({ WEBHOOK_ALLOWLIST: "a.test" })).toEqual([]);
  });
});

describe("apresentação dos estados", () => {
  it("todo estado tem rótulo TEXTUAL e ação sugerida", () => {
    for (const estado of [...ESTADOS, "desconhecido"]) {
      // Princípio VII: cor nunca é o único meio. O rótulo carrega o estado
      // sozinho, para quem lê num terminal ou com leitor de tela.
      expect(ROTULO_DE_ESTADO[estado]).toMatch(/^\[.+\]$/);
      expect(ACAO_SUGERIDA[estado]!.length).toBeGreaterThan(10);
    }
  });

  it("`erro_tls` diz que NÃO é indisponibilidade", () => {
    expect(ACAO_SUGERIDA.erro_tls!.toLowerCase()).toContain("não é indisponibilidade");
  });

  it("`autorizacao_insuficiente` diz para NÃO rotacionar", () => {
    // Rotacionar uma credencial que está boa é o desperdício que a distinção
    // entre 401 e 403 existe para evitar.
    expect(ACAO_SUGERIDA.autorizacao_insuficiente!.toLowerCase()).toContain("não rotacione");
  });

  it("`falha_autenticacao` manda rotacionar", () => {
    expect(ACAO_SUGERIDA.falha_autenticacao!.toLowerCase()).toContain("rotacione");
  });
});
