/**
 * Identidade do canal mTLS, tomada do SOCKET e entregue à rota (T146, B-011).
 *
 * **Nunca de cabeçalho enviado pelo cliente.** Um cabeçalho é forjável por quem
 * alcança a porta; o certificado apresentado no handshake não é.
 *
 * A ligação entre as duas metades é indireta por necessidade: quem vê o socket
 * é o servidor HTTPS (`server-mtls.mjs`), que trabalha com o `IncomingMessage`
 * do Node; quem decide é a rota, que recebe um `Request` da Web API construído
 * pelo Next. **São objetos diferentes** — anexar a identidade ao primeiro não a
 * faz aparecer no segundo, e foi exatamente assim que a primeira versão desta
 * fronteira devolveu `canal_nao_autenticado` para o worker legítimo, na
 * validação ponta a ponta de 2026-08-29.
 *
 * O que atravessa é um **tíquete**: um identificador aleatório que o servidor
 * guarda num registro em memória do processo e põe num cabeçalho interno. A
 * rota troca o tíquete pela identidade e **remove a entrada**. O cabeçalho do
 * cliente é apagado antes disso, então um tíquete vindo de fora não existe no
 * registro — e um valor que não está no registro não vira identidade nenhuma.
 */

/** Cabeçalho interno. O servidor apaga o que vier do cliente antes de escrever. */
export const CABECALHO_TICKET = "x-netops-mtls-ticket";

export type IdentidadeApresentada = {
  subjectDn: string;
  fingerprintSha256: string;
};

/**
 * Registro em memória, no `globalThis`.
 *
 * Não é cache nem estado compartilhado entre requisições: cada entrada vive do
 * handshake até a leitura da rota, no mesmo processo. Está no `globalThis`
 * porque o servidor e a rota são empacotados separadamente pelo Next, e um
 * módulo importado dos dois lados pode virar duas instâncias — duas instâncias
 * aqui significariam identidade escrita numa e procurada na outra.
 */
const CHAVE_REGISTRO = Symbol.for("netops.mtls.registro");

/** Teto de segurança: um vazamento de entradas não pode virar consumo sem fim. */
const MAXIMO_PENDENTE = 1024;

type Registro = Map<string, IdentidadeApresentada>;

function registro(): Registro {
  const alvo = globalThis as unknown as Record<symbol, Registro | undefined>;
  return (alvo[CHAVE_REGISTRO] ??= new Map<string, IdentidadeApresentada>());
}

/**
 * Guarda a identidade e devolve o tíquete que a representa.
 *
 * Chamado pelo servidor mTLS a cada handshake aceito — e, nos testes, por quem
 * precisa simular um canal já autenticado.
 */
export function emitirTicket(identidade: IdentidadeApresentada): string {
  const mapa = registro();
  if (mapa.size >= MAXIMO_PENDENTE) {
    // Requisição abandonada antes da rota deixa entrada órfã. Descartar a mais
    // antiga é seguro: ela já não tem quem a leia.
    const maisAntigo = mapa.keys().next();
    if (!maisAntigo.done) mapa.delete(maisAntigo.value);
  }
  const ticket = crypto.randomUUID();
  mapa.set(ticket, identidade);
  return ticket;
}

/**
 * Troca o tíquete da requisição pela identidade, consumindo a entrada.
 *
 * Devolve `null` quando não há — e `null` significa **canal não autenticado**,
 * jamais "confie assim mesmo".
 */
export function identidadeDoSocket(request: Request): IdentidadeApresentada | null {
  const ticket = request.headers.get(CABECALHO_TICKET);
  if (!ticket) return null;

  const mapa = registro();
  const identidade = mapa.get(ticket);
  // Consumo único: um tíquete relido serviria de credencial reutilizável, que é
  // precisamente o que o handshake existe para não ser.
  mapa.delete(ticket);
  return identidade ?? null;
}

/**
 * Anexa uma identidade a um `Request` já construído. **Uso de teste.**
 *
 * Em produção quem emite o tíquete é o servidor mTLS, sobre o `IncomingMessage`
 * — a rota nunca escreve a própria identidade.
 */
export function anexarIdentidade(request: Request, identidade: IdentidadeApresentada): void {
  request.headers.set(CABECALHO_TICKET, emitirTicket(identidade));
}
