import { NextResponse } from "next/server";
import type postgresType from "postgres";
import { resolveSession } from "../auth/session.js";
import { resolvePrincipal, type Principal } from "../rbac/principal.js";
import { resolveCorrelation, CORRELATION_HEADER } from "../observability/correlation.js";

/**
 * Fiação compartilhada das rotas do 1A.1.
 *
 * Cada requisição passa por exatamente este caminho: sessão revalidada →
 * escopo fixado na transação (RLS) → principal resolvido do banco (FR-049).
 * Nenhum perfil vem de cookie, nenhum escopo vem do corpo, e a negativa não
 * descreve o recurso negado (SR-014).
 */
export const SESSION_COOKIE = "netops_session";

type Pool = postgresType.Sql;

/** Contexto autorizado de uma requisição. */
export type RequestContext = {
  sessionId: string;
  userId: string;
  orgId: string;
  environmentId: string;
  principal: Extract<Principal, { ok: true }>;
  correlationId: string;
};

const json = (
  body: unknown,
  status: number,
  correlationId: string,
  extra?: Record<string, string>,
) =>
  NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      [CORRELATION_HEADER]: correlationId,
      ...extra,
    },
  });

/**
 * Erros de domínio → respostas sanitizadas. Toda mensagem destinada ao
 * operador é genérica; o detalhe vai para o log estruturado, que redige.
 */
export class DomainError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly detail?: string,
  ) {
    super(code);
    this.name = "DomainError";
  }
}

type Handler = (
  tx: postgresType.TransactionSql,
  ctx: RequestContext,
) => Promise<NextResponse>;

/**
 * Registra que a plataforma gerou a correlação. É `void` de propósito: um log
 * que falha não pode derrubar a requisição que ele apenas descreve.
 */
function logCorrelationGenerated(correlationId: string, path: string): Promise<void> {
  return import("../observability/logger.js").then(({ log }) => {
    log.info("correlação gerada pela plataforma", {
      correlationId,
      path,
      correlation_generated: true,
    });
  });
}

export function readSessionCookie(request: Request): string {
  return (
    (request.headers.get("cookie") ?? "")
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(SESSION_COOKIE + "="))
      ?.slice(SESSION_COOKIE.length + 1) ?? ""
  );
}

export async function withRequestContext(
  sql: Pool,
  request: Request,
  handler: Handler,
): Promise<NextResponse> {
  const correlation = resolveCorrelation(request.headers.get(CORRELATION_HEADER));
  const cid = correlation.id;

  // FR-037: requisição sem identificador recebe um gerado, E O FATO É
  // REGISTRADO. Sem isso, a correlação que aparece na trilha seria
  // indistinguível de uma que o chamador enviou — e a diferença importa: uma
  // cadeia que começa aqui não pode ser costurada com o que veio antes.
  if (correlation.generated) {
    void logCorrelationGenerated(cid, new URL(request.url).pathname);
  }

  try {
    const sessionId = readSessionCookie(request);
    if (!sessionId) return json({ error: "autenticacao_necessaria" }, 401, cid);

    return await sql.begin(async (tx) => {
      const sess = await resolveSession(tx, sessionId);
      // A razão da recusa fica no log; ao cliente vai só o código genérico.
      if (!sess.ok) return json({ error: "autenticacao_necessaria" }, 401, cid);

      const { id, userId, orgId, environmentId } = sess.session;
      if (!orgId || !environmentId) {
        return json({ error: "sem_escopo" }, 403, cid);
      }

      // set_local: o escopo vale só nesta transação, nunca vaza para a
      // próxima requisição servida pela mesma conexão do pool.
      await tx`select set_config('app.current_org', ${orgId}, true)`;
      await tx`select set_config('app.current_env', ${environmentId}, true)`;

      // FR-049: perfil, estado da organização e restrição de unidade lidos
      // do banco a cada requisição — nada de perfil vindo do cookie.
      const principal = await resolvePrincipal(tx, userId, orgId, environmentId);
      if (!principal.ok) return json({ error: "acesso_negado" }, 403, cid);

      const resposta = await handler(tx, {
        sessionId: id,
        userId,
        orgId,
        environmentId,
        principal,
        correlationId: cid,
      });
      // Princípio VI: TODA resposta carrega a correlação, não só as de erro —
      // é ela que costura requisição, auditoria e log na investigação.
      resposta.headers.set(CORRELATION_HEADER, cid);
      return resposta;
    });
  } catch (err) {
    if (err instanceof DomainError) {
      return json({ error: err.code }, err.status, cid);
    }
    // SR-014: nada do erro interno chega ao cliente.
    const { log } = await import("../observability/logger.js");
    log.error("falha interna na requisição", err, {
      path: new URL(request.url).pathname,
      correlationId: cid,
    });
    return json({ error: "erro_interno" }, 500, cid);
  }
}

/**
 * T326 · Variante para operações que fazem **chamada de rede longa** no meio.
 *
 * `withRequestContext` mantém uma transação aberta do início ao fim do handler.
 * Isso é certo para quase tudo — é o que faz a auditoria cair na mesma
 * transação da operação (FR-047). Mas a verificação de conector fala com um
 * sistema de terceiro pela rede, e segurar uma transação durante essa viagem
 * prenderia uma conexão do pool pelo tempo do timeout do conector. Alguns
 * conectores lentos esvaziariam o pool, e a plataforma inteira pararia — pelo
 * servidor de um cliente.
 *
 * Então esta variante **fecha a transação de autenticação antes de entregar o
 * controle** e passa o pool ao handler, que abre transações curtas: uma para
 * resolver e registrar a intenção, outra para gravar o resultado. A atomicidade
 * continua valendo dentro de cada uma; o que não existe é uma transação
 * atravessando a rede.
 */
export async function withRequestIdentity(
  sql: Pool,
  request: Request,
  handler: (ctx: RequestContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  const correlation = resolveCorrelation(request.headers.get(CORRELATION_HEADER));
  const cid = correlation.id;
  if (correlation.generated) {
    void logCorrelationGenerated(cid, new URL(request.url).pathname);
  }

  try {
    const sessionId = readSessionCookie(request);
    if (!sessionId) return json({ error: "autenticacao_necessaria" }, 401, cid);

    const contexto = await sql.begin(async (tx) => {
      const sess = await resolveSession(tx, sessionId);
      if (!sess.ok) return null;
      const { id, userId, orgId, environmentId } = sess.session;
      if (!orgId || !environmentId) return "sem_escopo" as const;
      await tx`select set_config('app.current_org', ${orgId}, true)`;
      await tx`select set_config('app.current_env', ${environmentId}, true)`;
      const principal = await resolvePrincipal(tx, userId, orgId, environmentId);
      if (!principal.ok) return "negado" as const;
      return { sessionId: id, userId, orgId, environmentId, principal, correlationId: cid };
    });

    if (contexto === null) return json({ error: "autenticacao_necessaria" }, 401, cid);
    if (contexto === "sem_escopo") return json({ error: "sem_escopo" }, 403, cid);
    if (contexto === "negado") return json({ error: "acesso_negado" }, 403, cid);

    const resposta = await handler(contexto);
    resposta.headers.set(CORRELATION_HEADER, cid);
    return resposta;
  } catch (err) {
    if (err instanceof DomainError) return json({ error: err.code }, err.status, cid);
    const { log } = await import("../observability/logger.js");
    log.error("falha interna na requisição", err, {
      path: new URL(request.url).pathname,
      correlationId: cid,
    });
    return json({ error: "erro_interno" }, 500, cid);
  }
}
