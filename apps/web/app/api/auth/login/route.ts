import { NextResponse } from "next/server";
import postgres from "postgres";
import { ConfiguracaoAusenteError } from "@/lib/db/client.js";

/**
 * Pool próprio desta rota (limite menor que o da aplicação), aberto na PRIMEIRA
 * requisição e não na importação do módulo: `next build` importa cada rota para
 * coletar dados de página, e abrir conexão ali fazia a imagem exigir a URL do
 * banco para ser construída (2026-08-27).
 */
let pool: ReturnType<typeof postgres> | undefined;
const getSql = (): ReturnType<typeof postgres> => {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ConfiguracaoAusenteError("DATABASE_URL");
  pool = postgres(url, { max: 5, onnotice: () => {} });
  return pool;
};

const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * FR-005, SR-010, SR-012 · Incremento 4.1 (D1, D2, P0).
 *
 * Credencial inválida permanece indistinguível. Zero pares → sessão válida +
 * destino sem escopo. Navegador → 303+Location; API → 204. Infra → erro_interno.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const { resolveOrigin, consume, loginRateLimit, trustedProxies } = await import(
      "@/lib/auth/origin.js"
    );
    const origin = resolveOrigin(
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        new URL(request.url).hostname,
      null,
      trustedProxies(),
    );

    if (!consume(`login:${origin}`, loginRateLimit())) {
      return NextResponse.json(
        { error: "limite_de_tentativas" },
        { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } },
      );
    }

    let login = "";
    let password = "";
    try {
      const tipo = request.headers.get("content-type") ?? "";
      if (
        tipo.includes("application/x-www-form-urlencoded") ||
        tipo.includes("multipart/form-data")
      ) {
        const form = await request.formData();
        const campo = (nome: string): string => {
          const v = form.get(nome);
          return typeof v === "string" ? v : "";
        };
        login = campo("login");
        password = campo("password");
      } else {
        const body = (await request.json()) as { login?: unknown; password?: unknown };
        login = typeof body.login === "string" ? body.login : "";
        password = typeof body.password === "string" ? body.password : "";
      }
    } catch {
      return NextResponse.json(
        { error: "credenciais_invalidas" },
        { status: 401, headers: NO_STORE },
      );
    }

    const { resolveCorrelation, CORRELATION_HEADER } = await import(
      "@/lib/observability/correlation.js"
    );
    const correlation = resolveCorrelation(request.headers.get(CORRELATION_HEADER));

    const result = await getSql().begin(async (tx) => {
      const { authenticate } = await import("@/lib/auth/authenticate.js");
      const { recordLoginAttempt } = await import("@/lib/audit/login-event.js");
      const r = await authenticate(tx, login, password);
      await recordLoginAttempt(tx, r, login, correlation.id);
      return r;
    });

    if (!result.ok) {
      if (result.reason === "bloqueio_temporario") {
        return NextResponse.json(
          { error: "bloqueio_temporario", retry_after_minutes: result.retryAfterMinutes },
          { status: 429, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        { error: "credenciais_invalidas" },
        { status: 401, headers: NO_STORE },
      );
    }

    const scopes = await getSql()<{ org_id: string; environment_id: string }[]>`
      select org_id, environment_id from user_scopes(${result.userId})
      order by org_id, environment_id`;

    const { resolvePostLoginDestination, isBrowserLoginClient } = await import(
      "@/lib/auth/post-login.js"
    );
    const destino = resolvePostLoginDestination(scopes);

    const { createSession } = await import("@/lib/auth/session.js");
    const session = await getSql().begin(async (tx) => {
      if (destino.kind === "escopo_unico") {
        return createSession(tx, result.userId, destino.orgId, destino.environmentId);
      }
      // N>1 ou N=0: sessão sem par ativo — seletor ou estado sem escopo (D2).
      return createSession(tx, result.userId, null, null);
    });

    const browser = isBrowserLoginClient(request);
    const response = browser
      ? new NextResponse(null, {
          status: 303,
          headers: { ...NO_STORE, Location: destino.path },
        })
      : new NextResponse(null, { status: 204, headers: NO_STORE });

    response.cookies.set({
      name: "netops_session",
      value: session.id,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
    return response;
  } catch (err) {
    if (err instanceof ConfiguracaoAusenteError) {
      const { log } = await import("@/lib/observability/logger.js");
      log.error("falha de configuração no login", err);
      return NextResponse.json({ error: "erro_interno" }, { status: 500, headers: NO_STORE });
    }
    const { log } = await import("@/lib/observability/logger.js");
    log.error("falha de infraestrutura no login", err);
    return NextResponse.json({ error: "erro_interno" }, { status: 500, headers: NO_STORE });
  }
}
