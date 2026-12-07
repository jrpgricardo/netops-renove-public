/**
 * Destino pós-login e detecção de cliente (Incremento 4.1 · D1 / B-005).
 *
 * Navegador → 303 + Location. API programática → 204 sem corpo.
 * Proibido usar 204+Location como redirect de browser.
 */

export type PostLoginDestination =
  | { kind: "escopo_unico"; path: string; orgId: string; environmentId: string }
  | { kind: "seletor"; path: "/escopo" }
  | { kind: "sem_escopo"; path: "/sem-escopo" };

export const PATH_SELETOR_ESCOPO = "/escopo" as const;
export const PATH_SEM_ESCOPO = "/sem-escopo" as const;
/** Home operacional do escopo único no MVP — painel (PRD §7 / 0062). */
export const PATH_HOME_ESCOPO = "/painel" as const;

/** Destinos de Location/res.url que o formulário de login pode seguir (anti open-redirect). */
export const POST_LOGIN_PATHS = [
  PATH_HOME_ESCOPO,
  PATH_SELETOR_ESCOPO,
  PATH_SEM_ESCOPO,
] as const;

/**
 * Aceita path relativo permitido ou URL same-origin cujo pathname está na lista.
 * Rejeita `//evil`, absolutas de outra origem e paths fora do pós-login.
 */
export function isAllowedPostLoginHref(href: string, origin: string): boolean {
  const permitido = POST_LOGIN_PATHS as readonly string[];
  try {
    if (href.startsWith("/") && !href.startsWith("//")) {
      const path = href.split(/[?#]/, 1)[0] ?? "";
      return permitido.includes(path);
    }
    const u = new URL(href, origin);
    if (u.origin !== origin) return false;
    return permitido.includes(u.pathname);
  } catch {
    return false;
  }
}

export function resolvePostLoginDestination(
  scopes: ReadonlyArray<{ org_id: string; environment_id: string }>,
): PostLoginDestination {
  if (scopes.length === 0) return { kind: "sem_escopo", path: PATH_SEM_ESCOPO };
  if (scopes.length === 1) {
    const unico = scopes[0]!;
    return {
      kind: "escopo_unico",
      path: PATH_HOME_ESCOPO,
      orgId: unico.org_id,
      environmentId: unico.environment_id,
    };
  }
  return { kind: "seletor", path: PATH_SELETOR_ESCOPO };
}

/**
 * Cliente browser: formulário HTML, header explícito, ou Accept que prioriza HTML.
 * Cliente API: JSON típico / header `api` / ausência de sinal de browser com JSON.
 */
export function isBrowserLoginClient(request: Request): boolean {
  const sinal = (request.headers.get("x-netops-client") ?? "").trim().toLowerCase();
  if (sinal === "browser") return true;
  if (sinal === "api") return false;

  const tipo = (request.headers.get("content-type") ?? "").toLowerCase();
  if (tipo.includes("application/x-www-form-urlencoded") || tipo.includes("multipart/form-data")) {
    return true;
  }

  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (accept.includes("text/html")) return true;
  if (accept.includes("application/json") && !accept.includes("text/html")) return false;

  // Sem sinal claro: tratar como API (204) — clientes de teste/integração JSON.
  return false;
}
