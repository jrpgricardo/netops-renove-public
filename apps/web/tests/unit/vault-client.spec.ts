import { describe, it, expect } from "vitest";
import {
  OpenBaoVault,
  VaultError,
  credentialPath,
  vaultFromEnv,
} from "../../lib/vault/client.js";

/**
 * T054 · Caminhos de falha do cliente do cofre (SR-014, Princípio IV).
 *
 * O cliente injeta o `fetch`, então os modos de falha do cofre — 403, 404,
 * 5xx, resposta sem versão, corpo que não é JSON, timeout — podem ser
 * exercidos sem derrubar contêiner. O que se verifica aqui é a CLASSIFICAÇÃO:
 * cada falha precisa virar um `kind` distinto, porque é ele que a rota usa
 * para decidir entre 404, 409 e 502.
 */
// 204 não admite corpo — nem string vazia. Passar `null` é o que o construtor
// de Response exige, e é assim que o cofre responde a um DELETE bem-sucedido.
const resposta = (status: number, body: unknown = null): Response =>
  new Response(body === null ? null : JSON.stringify(body), { status });

const fetcherFixo = (r: Response | (() => Response | Promise<Response>)) =>
  ((() => (typeof r === "function" ? r() : Promise.resolve(r))) as unknown) as typeof fetch;

describe("cliente do cofre", () => {
  describe("caminho no cofre", () => {
    it("carrega organização e ambiente — é o que a política usa (SR-001)", () => {
      const p = credentialPath("org-1", "env-1", "borda-sul");
      expect(p).toBe("org/org-1/env/env-1/credential/borda-sul");
    });

    it("normaliza o apelido para caracteres seguros de caminho", () => {
      expect(credentialPath("o", "e", "Borda Sul / Núcleo")).toBe(
        "org/o/env/e/credential/borda-sul---n-cleo",
      );
    });
  });

  describe("classificação de falhas", () => {
    const casos = [
      { status: 403, kind: "negado" },
      { status: 404, kind: "nao_encontrado" },
      { status: 500, kind: "indisponivel" },
      { status: 503, kind: "indisponivel" },
      { status: 400, kind: "invalido" },
    ] as const;

    for (const c of casos) {
      it(`${c.status} vira ${c.kind}`, async () => {
        const v = new OpenBaoVault("http://cofre", "t", "secret", fetcherFixo(resposta(c.status)));
        const err = await v.write("p", "api_token", "s").then(
          () => null,
          (e: unknown) => e,
        );
        expect(err).toBeInstanceOf(VaultError);
        expect((err as VaultError).kind).toBe(c.kind);
      });
    }

    it("resposta 200 sem versão é inválida, não sucesso silencioso", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(resposta(200, { data: {} })),
      );
      const err = await v.write("p", "api_token", "s").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("invalido");
    });

    it("corpo que não é JSON é reportado como inválido", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(new Response("<html>gateway</html>", { status: 200 })),
      );
      const err = await v.write("p", "api_token", "s").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("invalido");
    });

    it("rede indisponível vira 'indisponivel', não erro cru", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(() => Promise.reject(new TypeError("fetch failed"))),
      );
      const err = await v.write("p", "api_token", "s").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("indisponivel");
    });

    it("timeout aborta e vira 'indisponivel'", async () => {
      const pendura = ((_u: string, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
        })) as unknown as typeof fetch;
      const v = new OpenBaoVault("http://cofre", "t", "secret", pendura, 20);
      const err = await v.write("p", "api_token", "s").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("indisponivel");
    });
  });

  describe("escrita e rotação", () => {
    it("devolvem a versão informada pelo cofre, sobre o mesmo caminho (FR-025)", async () => {
      let n = 0;
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(() => resposta(200, { data: { version: ++n } })),
      );
      expect(await v.write("p", "ssh_password", "s")).toEqual({ path: "p", version: 1 });
      expect(await v.rotate("p", "ssh_password", "s")).toEqual({ path: "p", version: 2 });
    });
  });

  describe("destruição", () => {
    it("conta as versões dos metadados antes de destruir (FR-051)", async () => {
      const chamadas: string[] = [];
      const fetcher = ((url: string, init?: RequestInit) => {
        chamadas.push(`${init?.method ?? "GET"} ${url}`);
        if (init?.method === "DELETE") return Promise.resolve(resposta(204));
        return Promise.resolve(resposta(200, { data: { versions: { "1": {}, "2": {}, "3": {} } } }));
      }) as unknown as typeof fetch;

      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcher);
      expect(await v.destroyAll("p")).toBe(3);

      // Ordem: metadados primeiro, destruição depois — e a destruição é sobre
      // `metadata`, que é irreversível, nunca sobre `data`, que teria undelete.
      expect(chamadas[0]).toBe("GET http://cofre/v1/secret/metadata/p");
      expect(chamadas[1]).toBe("DELETE http://cofre/v1/secret/metadata/p");
    });

    it("caminho inexistente é recusado antes de qualquer DELETE", async () => {
      const chamadas: string[] = [];
      const fetcher = ((url: string, init?: RequestInit) => {
        chamadas.push(init?.method ?? "GET");
        return Promise.resolve(resposta(404));
      }) as unknown as typeof fetch;
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcher);
      const err = await v.destroyAll("p").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("nao_encontrado");
      expect(chamadas).toEqual(["GET"]);
    });

    it("falha no DELETE é propagada — destruição parcial não vira sucesso", async () => {
      const fetcher = ((_u: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === "DELETE"
            ? resposta(403)
            : resposta(200, { data: { versions: { "1": {} } } }),
        )) as unknown as typeof fetch;
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcher);
      const err = await v.destroyAll("p").then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as VaultError).kind).toBe("negado");
    });

    it("metadados sem versões contam zero, sem quebrar", async () => {
      const fetcher = ((_u: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === "DELETE" ? resposta(204) : resposta(200, { data: {} }),
        )) as unknown as typeof fetch;
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcher);
      expect(await v.destroyAll("p")).toBe(0);
    });
  });

  describe("referência sem valor", () => {
    it("rede fora não vira apto", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(() => Promise.reject(new TypeError("fetch failed"))),
      );
      expect(await v.checkReference("p")).toEqual({ outcome: "cofre_indisponivel" });
    });

    it("HTTP 503 não vira apto", async () => {
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcherFixo(resposta(503)));
      expect(await v.checkReference("p")).toEqual({ outcome: "cofre_indisponivel" });
    });

    it("corpo que não é JSON não vira apto", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(new Response("<html>", { status: 200 })),
      );
      expect(await v.checkReference("p")).toEqual({ outcome: "cofre_indisponivel" });
    });

    it("versão ausente ou destruída não vira apto", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(() =>
          resposta(200, { data: { versions: { "1": { destroyed: true }, "2": {} } } }),
        ),
      );
      expect(await v.checkReference("p", 1)).toEqual({ outcome: "referencia_inexistente" });
      expect(await v.checkReference("p", 9)).toEqual({ outcome: "referencia_inexistente" });
    });

    it("versão viva devolve apto sem campo de valor", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(resposta(200, { data: { versions: { "2": {} } } })),
      );
      const desfecho = await v.checkReference("p", 2);
      expect(desfecho).toEqual({ outcome: "apto", versoes: 1 });
      expect(JSON.stringify(desfecho)).not.toMatch(/secret|password|token/i);
    });
  });

  describe("saúde", () => {
    it("true quando o cofre responde", async () => {
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcherFixo(resposta(200, {})));
      expect(await v.health()).toBe(true);
    });

    it("false — e nunca lança — quando não responde", async () => {
      const v = new OpenBaoVault(
        "http://cofre",
        "t",
        "secret",
        fetcherFixo(() => Promise.reject(new Error("down"))),
      );
      expect(await v.health()).toBe(false);
    });

    it("false em resposta de erro", async () => {
      const v = new OpenBaoVault("http://cofre", "t", "secret", fetcherFixo(resposta(503)));
      expect(await v.health()).toBe(false);
    });
  });

  describe("configuração por ambiente", () => {
    it("exige endereço e token — falha cedo, não na primeira escrita", () => {
      expect(() => vaultFromEnv({})).toThrow(/BAO_ADDR ou BAO_TOKEN/);
      expect(() => vaultFromEnv({ BAO_ADDR: "http://x" })).toThrow();
      expect(() => vaultFromEnv({ BAO_TOKEN: "t" })).toThrow();
    });

    it("constrói o cliente quando o ambiente está completo", () => {
      const v = vaultFromEnv({ BAO_ADDR: "http://x", BAO_TOKEN: "t" });
      expect(v).toBeInstanceOf(OpenBaoVault);
    });
  });
});
