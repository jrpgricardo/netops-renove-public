import { VaultError } from "../vault/client.js";
import type { AssinadorTransit } from "./claim.js";

/**
 * T121 · Adaptador do motor Transit do OpenBao.
 *
 * **A chave privada nunca sai do cofre.** Este módulo envia bytes e recebe
 * assinatura; não existe função de leitura, exportação ou download de chave —
 * nem privada, nem comentada, nem "para uso futuro", pela mesma razão que
 * `lib/vault/client.ts` não tem `readSecret`.
 *
 * A chave é criada com `exportable=false`, propriedade IMUTÁVEL no Transit:
 * `transit/export/signing-key/<nome>` é recusado pelo próprio cofre. A garantia
 * não depende de a política estar certa nem de ninguém se lembrar dela.
 */
export class TransitSigner implements AssinadorTransit {
  /**
   * Versão da chave, memorizada entre chamadas. É METADADO PÚBLICO — não é a
   * chave, é o número dela. Consultá-la a cada emissão dobraria as idas ao
   * cofre no caminho quente por um dado que só muda quando alguém rotaciona.
   */
  private versaoConhecida: number | undefined;

  constructor(
    private readonly addr: string,
    private readonly token: string,
    private readonly keyName: string,
    private readonly mount = "transit",
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = 5_000,
  ) {}

  private async call(
    method: "GET" | "POST",
    caminho: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetcher(`${this.addr}/v1/${this.mount}/${caminho}`, {
        method,
        headers: { "X-Vault-Token": this.token, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null;
      if (res.status === 403) throw new VaultError("acesso negado pelo cofre", "negado", 403);
      if (res.status === 404) throw new VaultError("chave de assinatura inexistente", "nao_encontrado", 404);
      if (res.status >= 500) throw new VaultError("cofre indisponível", "indisponivel", res.status);
      if (!res.ok) throw new VaultError(`resposta inesperada do cofre`, "invalido", res.status);
      return json?.data ?? {};
    } catch (e) {
      if (e instanceof VaultError) throw e;
      // Timeout e erro de rede são indisponibilidade — e a distinção importa:
      // `cofre_indisponivel` manda o operador olhar o serviço, `negado` manda
      // olhar a política.
      throw new VaultError("cofre inalcançável", "indisponivel");
    } finally {
      clearTimeout(timer);
    }
  }

  async sign(input: Uint8Array): Promise<string> {
    const data = await this.call("POST", `sign/${this.keyName}`, {
      input: Buffer.from(input).toString("base64"),
    });
    const assinatura = data["signature"];
    if (typeof assinatura !== "string") {
      throw new VaultError("cofre não devolveu assinatura", "invalido");
    }
    return assinatura;
  }

  async latestVersion(): Promise<number> {
    if (this.versaoConhecida !== undefined) return this.versaoConhecida;
    const data = await this.call("GET", `keys/${this.keyName}`);
    const v = data["latest_version"];
    if (typeof v !== "number") throw new VaultError("cofre não devolveu a versão da chave", "invalido");
    this.versaoConhecida = v;
    return v;
  }

  /** Esquece a versão memorizada. Chamado após rotação, em manutenção. */
  esquecerVersao(): void {
    this.versaoConhecida = undefined;
  }
}

export function transitFromEnv(env: Partial<Record<string, string>> = process.env): TransitSigner {
  const addr = env.BAO_ADDR;
  const token = env.BAO_TOKEN;
  if (!addr || !token) throw new Error("BAO_ADDR ou BAO_TOKEN ausente");
  return new TransitSigner(addr, token, env.BAO_CLAIM_KEY ?? "netops-claim");
}
