/**
 * T032 · Origem confiável e limite de requisições (SR-010, SR-011).
 *
 * A origem é o endereço do socket, EXCETO quando a requisição chega de um proxy
 * declarado na lista de confiáveis — só então o cabeçalho de encaminhamento vale.
 *
 * Sem essa distinção o limite de requisições vira decoração numa instalação
 * atrás de proxy reverso: ou todo mundo compartilha o IP do proxy, ou qualquer
 * cliente forja o cabeçalho e escapa do limite escolhendo um IP novo por
 * tentativa. A lista é definida na implantação, nunca pela aplicação.
 */
export function trustedProxies(
  env: Partial<Record<string, string>> = process.env,
): readonly string[] {
  return (env.TRUSTED_PROXIES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function resolveOrigin(
  socketAddress: string,
  forwardedFor: string | null | undefined,
  proxies: readonly string[] = trustedProxies(),
): string {
  if (!proxies.includes(socketAddress)) return socketAddress;
  // O primeiro da lista é o cliente; os seguintes são a cadeia de proxies.
  const first = forwardedFor?.split(",")[0]?.trim();
  return first && first.length > 0 ? first : socketAddress;
}

/**
 * Limite por janela deslizante, em memória do processo.
 *
 * ponytail: contador local, suficiente para instalação de um nó. Quando houver
 * mais de uma réplica da aplicação, isto precisa de armazenamento compartilhado
 * — o mesmo que o 1A.2 traz para idempotência.
 */
type Bucket = { hits: number[]; };
const buckets = new Map<string, Bucket>();

export type RateLimit = { limit: number; windowMs: number };

export const LIMITS = {
  /** SR-010: 60 requisições por minuto por usuário autenticado. */
  authenticated: { limit: 60, windowMs: 60_000 },
  /** SR-010: 10 tentativas de autenticação por minuto por origem. */
  login: { limit: 10, windowMs: 60_000 },
} as const satisfies Record<string, RateLimit>;

/**
 * Limite de login efetivo. Em E2E (`NETOPS_E2E_LOGIN_RATE_LIMIT`) a suíte
 * Playwright reutiliza a mesma origem (127.0.0.1) em dezenas de specs e esgota
 * o piso de produção — elevação só via env explícito do harness, nunca default.
 */
export function loginRateLimit(
  env: Partial<Record<string, string>> = process.env,
): RateLimit {
  const bruto = env.NETOPS_E2E_LOGIN_RATE_LIMIT?.trim();
  if (!bruto) return LIMITS.login;
  const n = Number(bruto);
  if (!Number.isInteger(n) || n < LIMITS.login.limit || n > 10_000) {
    return LIMITS.login;
  }
  return { limit: n, windowMs: LIMITS.login.windowMs };
}

export function consume(key: string, rule: RateLimit, now = Date.now()): boolean {
  const b = buckets.get(key) ?? { hits: [] };
  b.hits = b.hits.filter((t) => now - t < rule.windowMs);
  if (b.hits.length >= rule.limit) {
    buckets.set(key, b);
    return false;
  }
  b.hits.push(now);
  buckets.set(key, b);
  return true;
}

export function resetLimits(): void {
  buckets.clear();
}
