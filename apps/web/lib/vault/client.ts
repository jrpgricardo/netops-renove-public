import { vaultDataForMethod, type AuthMethod, type SecretPayload } from "./methods.js";

/**
 * T054 · Cliente do cofre (FR-023, SR-007, SR-008).
 *
 * **Este módulo não tem função de leitura de valor, e isso é o requisito.**
 * Não existe `readSecret`, `getValue` nem equivalente — nem privado, nem
 * comentado, nem "para uso futuro". Um caminho de leitura que exista mas não
 * seja chamado ainda é um caminho de leitura: basta alguém precisar dele numa
 * terça-feira apertada. A permissão de leitura pertence ao worker, no 1B, com
 * política própria no cofre.
 *
 * O que existe aqui: escrever (uma vez), rotacionar (nova versão sobre a mesma
 * referência) e destruir (todas as versões, sem volta). Metadados — número de
 * versões, datas — são lidos, porque não são o segredo e a plataforma precisa
 * deles para contar o que destruiu.
 *
 * O caminho no cofre carrega organização e ambiente por construção. É o que
 * torna a política do OpenBao (T058) capaz de recusar acesso cruzado sem
 * depender de a aplicação ter montado a consulta certa (SR-001).
 */
export type VaultRef = { path: string; version: number };

export class VaultError extends Error {
  constructor(
    message: string,
    public readonly kind: "indisponivel" | "negado" | "nao_encontrado" | "invalido",
    public readonly status?: number,
  ) {
    super(message);
    this.name = "VaultError";
  }
}

/** Contrato de domínio (Princípio IV). O duplo de teste implementa isto. */
export interface Vault {
  write(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef>;
  rotate(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef>;
  /** Destrói TODAS as versões. Irreversível. Devolve quantas foram destruídas. */
  destroyAll(path: string): Promise<number>;
  /**
   * T140 · Confirma que a referência EXISTE e que a política autoriza —
   * **sem ler o valor**. Base do preflight (FR-035).
   */
  checkReference(path: string, version?: number): Promise<DesfechoReferencia>;
  health(): Promise<boolean>;
}

/**
 * Os quatro desfechos que FR-035 exige distinguir. Confundir "política negou"
 * com "cofre indisponível" manda o operador para o diagnóstico errado: a
 * primeira pede ajuste de permissão, a segunda pede olhar o serviço.
 */
export type DesfechoReferencia =
  | { outcome: "apto"; versoes: number }
  | { outcome: "referencia_inexistente" }
  | { outcome: "politica_negou" }
  | { outcome: "cofre_indisponivel" };

export function credentialPath(orgId: string, envId: string, alias: string): string {
  // O apelido é único por ambiente (UNIQUE no banco), então o caminho é
  // estável e não depende de identificador gerado — o que permite escrever no
  // cofre e persistir a referência na mesma transação lógica.
  const seguro = alias.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  return `org/${orgId}/env/${envId}/credential/${seguro}`;
}

type Fetcher = typeof fetch;

export class OpenBaoVault implements Vault {
  constructor(
    private readonly addr: string,
    private readonly token: string,
    private readonly mount = "secret",
    private readonly fetcher: Fetcher = fetch,
    private readonly timeoutMs = 5_000,
  ) {}

  private async call(
    method: "GET" | "POST" | "DELETE",
    url: string,
    body?: unknown,
  ): Promise<{ status: number; json: Record<string, unknown> | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetcher(url, {
        method,
        headers: {
          "X-Vault-Token": this.token,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      const texto = await res.text();
      // O corpo de erro do cofre pode citar o caminho, nunca o valor. Ainda
      // assim não é propagado: as rotas emitem código, não mensagem de origem.
      const json = texto ? (JSON.parse(texto) as Record<string, unknown>) : null;
      return { status: res.status, json };
    } catch (err) {
      if (err instanceof SyntaxError) {
        throw new VaultError("resposta do cofre não é JSON", "invalido");
      }
      throw new VaultError("cofre indisponível", "indisponivel");
    } finally {
      clearTimeout(timer);
    }
  }

  private classify(status: number): never {
    if (status === 403) throw new VaultError("política do cofre negou", "negado", 403);
    if (status === 404) throw new VaultError("caminho não existe no cofre", "nao_encontrado", 404);
    if (status >= 500) throw new VaultError("cofre indisponível", "indisponivel", status);
    throw new VaultError("requisição recusada pelo cofre", "invalido", status);
  }

  private async put(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef> {
    const data = vaultDataForMethod(method, secret);
    const r = await this.call("POST", `${this.addr}/v1/${this.mount}/data/${path}`, {
      data,
    });
    if (r.status < 200 || r.status >= 300) this.classify(r.status);

    const dados = (r.json?.data ?? {}) as { version?: number };
    if (typeof dados.version !== "number") {
      throw new VaultError("cofre não devolveu versão", "invalido", r.status);
    }
    return { path, version: dados.version };
  }

  write(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef> {
    return this.put(path, method, secret);
  }

  /**
   * FR-025: rotacionar NÃO altera a referência. O mesmo caminho recebe uma
   * versão nova — quem aponta para a credencial continua apontando, e a
   * plataforma só atualiza o número.
   */
  rotate(path: string, method: AuthMethod, secret: SecretPayload): Promise<VaultRef> {
    return this.put(path, method, secret);
  }

  /**
   * FR-051 · Destruição irreversível.
   *
   * `DELETE` em `metadata` remove o caminho e TODAS as versões, sem lixeira e
   * sem undelete — diferente de `DELETE` em `data`, que apenas marca a versão
   * corrente como apagada e pode ser desfeito. A escolha é deliberada: uma
   * revogação que pudesse ser desfeita não é revogação.
   *
   * A contagem vem dos METADADOS lidos antes da destruição. Ler metadados não
   * é ler o segredo: nenhum valor trafega, e a trilha do cofre registra a
   * operação sobre `metadata`, nunca sobre `data` (SR-008, SC-009).
   */
  async destroyAll(path: string): Promise<number> {
    const meta = await this.call("GET", `${this.addr}/v1/${this.mount}/metadata/${path}`);
    if (meta.status === 404) throw new VaultError("credencial não existe no cofre", "nao_encontrado", 404);
    if (meta.status < 200 || meta.status >= 300) this.classify(meta.status);

    const dados = (meta.json?.data ?? {}) as { versions?: Record<string, unknown> };
    const quantas = Object.keys(dados.versions ?? {}).length;

    const del = await this.call("DELETE", `${this.addr}/v1/${this.mount}/metadata/${path}`);
    if (del.status < 200 || del.status >= 300) this.classify(del.status);

    return quantas;
  }

  /**
   * Verifica EXISTÊNCIA e AUTORIZAÇÃO, jamais valor (FR-035, SR-008).
   *
   * A consulta é sobre `metadata`, nunca sobre `data`. A distinção é visível na
   * trilha do próprio cofre — é assim que SC-009 é verificado como fato e não
   * como intenção: a suíte lê a trilha e exige zero leituras de `secret/data/*`.
   *
   * Um 403 aqui é `politica_negou` e NÃO indisponibilidade: o cofre respondeu,
   * e respondeu que não. Tratá-lo como serviço fora mandaria alguém reiniciar
   * um cofre saudável.
   */
  async checkReference(path: string, version?: number): Promise<DesfechoReferencia> {
    let meta: { status: number; json: Record<string, unknown> | null };
    try {
      meta = await this.call("GET", `${this.addr}/v1/${this.mount}/metadata/${path}`);
    } catch {
      return { outcome: "cofre_indisponivel" };
    }

    if (meta.status === 404) return { outcome: "referencia_inexistente" };
    if (meta.status === 403) return { outcome: "politica_negou" };
    if (meta.status < 200 || meta.status >= 300) return { outcome: "cofre_indisponivel" };

    const dados = (meta.json?.data ?? {}) as {
      versions?: Record<string, { destroyed?: boolean; deletion_time?: string }>;
    };
    const versoes = dados.versions ?? {};
    const vivas = Object.entries(versoes).filter(
      ([, v]) => !v.destroyed && !v.deletion_time,
    );
    if (vivas.length === 0) return { outcome: "referencia_inexistente" };

    // Versão específica pedida: existir o caminho não basta se a versão que a
    // operação usaria foi destruída.
    if (version !== undefined) {
      const alvo = versoes[String(version)];
      if (!alvo || alvo.destroyed || alvo.deletion_time) {
        return { outcome: "referencia_inexistente" };
      }
    }

    return { outcome: "apto", versoes: vivas.length };
  }

  async health(): Promise<boolean> {
    try {
      const r = await this.call("GET", `${this.addr}/v1/sys/health`);
      return r.status >= 200 && r.status < 300;
    } catch {
      return false;
    }
  }
}

/**
 * Instância da aplicação, configurada por ambiente. Aceita mapa parcial: o que
 * importa é o que se lê, não o ambiente inteiro — exigir `ProcessEnv` completo
 * obrigaria cada teste a montá-lo para verificar a leitura de duas chaves.
 */
export function vaultFromEnv(env: Partial<Record<string, string>> = process.env): Vault {
  const addr = env.BAO_ADDR;
  const token = env.BAO_TOKEN;
  if (!addr || !token) throw new Error("BAO_ADDR ou BAO_TOKEN ausente");
  return new OpenBaoVault(addr, token, env.BAO_MOUNT ?? "secret");
}
