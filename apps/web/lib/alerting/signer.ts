import { VaultError } from "@/lib/vault/client.js";

/**
 * T166 · Assinatura do corpo do webhook pelo Transit (FR-043, SR-008, ADR-0011).
 *
 * **A chave nunca sai do cofre.** A ADR-0011 pede segredo por endpoint guardado
 * no cofre; a Constitution proíbe caminho de leitura de valor de segredo na
 * aplicação. As duas coisas só são verdadeiras ao mesmo tempo se quem assina
 * for o COFRE: a aplicação envia os bytes e recebe o HMAC. Não existe função de
 * leitura aqui — nem privada, nem comentada, nem "para uso futuro".
 *
 * Uma chave POR DESTINO (`netops-webhook-<ref>`): se o segredo de um receptor
 * vazar, o comprometimento para nele.
 *
 * O cabeçalho enviado declara a VERSÃO da chave, como o `kid` do JWT declara a
 * da claim. Sem isso, uma rotação faria toda assinatura em trânsito virar
 * inválida sem que o receptor pudesse saber por quê.
 */

export const CABECALHO_ASSINATURA = "x-netops-signature";
export const PREFIXO_CHAVE = "netops-webhook-";

export interface AssinadorWebhook {
  /** Devolve `v<versão>=<hmac base64>`. Nunca devolve, nem aceita, a chave. */
  assinar(secretRef: string, corpo: string): Promise<string>;
}

type RespostaHmac = { data?: { hmac?: string } };
type RespostaChave = { data?: { latest_version?: number } };

/**
 * Nome da chave a partir da referência do endpoint.
 *
 * Sanitizado: a referência vem do banco, e um valor com `/` alcançaria outro
 * caminho do cofre. O glob da política termina em `*`, então um `/` injetado
 * atravessaria para onde a política não pretendia ir.
 */
export function nomeDaChave(secretRef: string): string {
  const limpo = secretRef.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 100);
  return `${PREFIXO_CHAVE}${limpo}`;
}

export class TransitWebhookSigner implements AssinadorWebhook {
  constructor(
    private readonly addr: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async assinar(secretRef: string, corpo: string): Promise<string> {
    const chave = nomeDaChave(secretRef);
    const versao = await this.versaoCorrente(chave);

    const r = await this.chamar(`transit/hmac/${chave}`, {
      input: Buffer.from(corpo, "utf8").toString("base64"),
      algorithm: "sha2-256",
    });
    const corpoResp = (await r.json()) as RespostaHmac;
    const hmac = corpoResp.data?.hmac;
    if (!hmac) {
      throw new VaultError("resposta do Transit sem assinatura", "indisponivel");
    }
    // `vault:v1:<base64>` → `v1=<base64>`: o receptor não precisa conhecer o
    // formato interno do cofre para verificar.
    return hmac.replace(/^vault:v(\d+):/, (_m, v: string) => `v${v}=`) || `v${versao}=${hmac}`;
  }

  private async versaoCorrente(chave: string): Promise<number> {
    const r = await this.chamar(`transit/keys/${chave}`);
    const corpo = (await r.json()) as RespostaChave;
    return corpo.data?.latest_version ?? 1;
  }

  private async chamar(caminho: string, corpo?: unknown): Promise<Response> {
    let r: Response;
    try {
      r = await this.fetchImpl(`${this.addr}/v1/${caminho}`, {
        method: corpo ? "POST" : "GET",
        headers: {
          "X-Vault-Token": this.token,
          ...(corpo ? { "content-type": "application/json" } : {}),
        },
        ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      });
    } catch {
      throw new VaultError("cofre inalcançável para assinar o webhook", "indisponivel");
    }

    if (r.status === 403) {
      // Política negou é diagnóstico próprio: pede ajuste de permissão, não
      // olhar o serviço. Confundir os dois manda o operador para o lugar errado.
      throw new VaultError("política do cofre não autoriza assinar este destino", "negado");
    }
    if (!r.ok) {
      throw new VaultError("o cofre recusou a assinatura", "indisponivel");
    }
    return r;
  }
}

export function assinadorDoAmbiente(
  env: Partial<Record<string, string>> = process.env,
): AssinadorWebhook {
  const addr = env.BAO_ADDR;
  const token = env.BAO_TOKEN;
  if (!addr || !token) {
    throw new VaultError("endereço ou token do cofre ausentes", "indisponivel");
  }
  return new TransitWebhookSigner(addr, token);
}
