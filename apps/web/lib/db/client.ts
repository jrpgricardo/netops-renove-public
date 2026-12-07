import postgres from "postgres";

/**
 * Conexão da APLICAÇÃO. Usa o papel `netops_app`, que:
 *   - não tem BYPASSRLS (FR-004, SR-001);
 *   - não tem UPDATE nem DELETE em audit_log (FR-014, SR-004).
 *
 * O papel administrativo (`netops_owner`) é usado apenas por migração e pelo
 * processo de descarte, nunca pelo caminho da aplicação (FR-016).
 *
 * NÃO envolver este cliente com `drizzle()`: o driver postgres-js do Drizzle
 * substitui os parsers de tipo do cliente para devolver texto cru e fazer o
 * mapeamento por conta própria. O efeito colateral é silencioso e caro —
 * `timestamptz` passa a chegar como string, e comparações de expiração de
 * sessão (`created_at.getTime()`) quebram em tempo de execução. Quando o
 * Drizzle entrar, ele recebe um cliente próprio.
 *
 * INICIALIZAÇÃO PREGUIÇOSA (2026-08-27). Antes, `DATABASE_URL` era lida e o
 * pool era aberto no CORPO do módulo. Isso fazia `next build` falhar: a coleta
 * de dados de página importa cada rota, a importação abria conexão, e a imagem
 * só podia ser construída com a URL do banco presente — fronteira no lugar
 * errado, porque construir não é operar.
 *
 * Agora a URL é exigida na PRIMEIRA operação que realmente precisa do banco.
 * Importar este módulo não lê ambiente e não conecta.
 */

/** Configuração obrigatória ausente em tempo de execução. */
export class ConfiguracaoAusenteError extends Error {
  /** Código estável para o chamador ramificar sem inspecionar a mensagem. */
  readonly code = "configuracao_ausente" as const;
  /** Nome da variável — nunca o valor, que não existe justamente por isso. */
  readonly variavel: string;

  constructor(variavel: string) {
    // A mensagem descreve a REGRA, nunca o que foi recebido. Aqui não há valor
    // a vazar, e a forma segue a mesma dos demais erros de configuração para
    // que o hábito valha quando houver.
    super(`configuração ausente: ${variavel} não está definida no ambiente`);
    this.name = "ConfiguracaoAusenteError";
    this.variavel = variavel;
  }
}

type Cliente = ReturnType<typeof postgres>;

let instancia: Cliente | undefined;

/**
 * Abre o pool na primeira chamada e o reaproveita. Falha de forma observável
 * quando a configuração não existe: erro tipado, com código estável, e não um
 * `undefined` que só apareceria como falha obscura três camadas adiante.
 */
export function getSql(): Cliente {
  if (instancia) return instancia;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfiguracaoAusenteError("DATABASE_URL");
  instancia = postgres(url, { max: 10, onnotice: () => {} });
  return instancia;
}

/** Fecha o pool e permite reabri-lo. Usado pelo encerramento dos testes. */
export async function closeSql(): Promise<void> {
  const atual = instancia;
  instancia = undefined;
  if (atual) await atual.end({ timeout: 5 });
}

/**
 * `sql` continua sendo o que sempre foi para quem chama: template tag, `begin`,
 * `end`, `unsafe`. O proxy só adia a conexão até o primeiro uso — o contrato
 * dos 14 módulos que importam este arquivo não muda em nada.
 */
export const sql: Cliente = new Proxy(function () {} as unknown as Cliente, {
  apply(_alvo, _this, args: unknown[]): unknown {
    const chamar = getSql() as unknown as (...a: unknown[]) => unknown;
    return chamar(...args);
  },
  get(_alvo, prop, receptor): unknown {
    const cliente = getSql() as unknown as Record<string | symbol, unknown>;
    const valor: unknown = Reflect.get(cliente, prop, receptor);
    return typeof valor === "function"
      ? (valor as (...a: unknown[]) => unknown).bind(cliente)
      : valor;
  },
  set(_alvo, prop, valor: unknown): boolean {
    const cliente = getSql() as unknown as Record<string | symbol, unknown>;
    return Reflect.set(cliente, prop, valor);
  },
  has(_alvo, prop): boolean {
    return prop in (getSql() as unknown as object);
  },
});
