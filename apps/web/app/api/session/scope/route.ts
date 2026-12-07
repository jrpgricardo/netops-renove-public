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
const bad = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: NO_STORE });

/** FR-003, FR-006, FR-011, SR-013. Troca o par organização e ambiente ativos. */
export async function PUT(request: Request): Promise<Response> {
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("netops_session="))
    ?.slice("netops_session=".length);

  if (!cookie) return bad("autenticacao_necessaria", 401);

  let orgId = "";
  let envId = "";
  try {
    const body = (await request.json()) as { org_id?: unknown; environment_id?: unknown };
    orgId = typeof body.org_id === "string" ? body.org_id : "";
    envId = typeof body.environment_id === "string" ? body.environment_id : "";
  } catch {
    return bad("requisicao_malformada", 400);
  }

  const correlation =
    request.headers.get("x-correlation-id") ??
    (await import("@/lib/observability/correlation.js")).uuidV7();

  try {
    return await getSql().begin(async (tx) => {
      // Sessão válida? (mesma verificação de resolveSession, sem import cíclico)
      const [sess] = await tx<{ id: string; user_id: string; created_at: Date }[]>`
        select s.id, s.user_id, s.created_at from session s join app_user u on u.id = s.user_id
         where s.id = ${cookie} and u.status = 'ativo' and s.revoked_at is null and s.expires_at > now()`;
      if (!sess) return bad("autenticacao_necessaria", 401);
      const { sessaoPassouTetoAbsoluto } = await import("@/lib/auth/session.js");
      if (sessaoPassouTetoAbsoluto(sess.created_at)) {
        return bad("autenticacao_necessaria", 401);
      }

      // O usuário TEM perfil no par pedido? A existência do par para OUTRA
      // pessoa não é revelada — a resposta é a mesma para "não existe".
      const [vinculo] = await tx<{ id: string }[]>`
        select environment_id as id from user_scopes(${sess.user_id})
         where org_id = ${orgId} and environment_id = ${envId}`;
      if (!vinculo) return bad("acesso_negado", 403);

      // T177 (B-002) · A troca acontece por `switchScope`, e não em linha aqui.
      //
      // Até 2026-08-30 esta rota revogava e recriava a sessão por conta própria,
      // enquanto `lib/auth/session.ts` exportava `switchScope` fazendo o mesmo —
      // uma função de domínio sem chamador e a regra crítica morando na borda
      // HTTP. Duas descrições da mesma regra divergem na primeira alteração que
      // tocar só uma delas, e esta já tinha divergido: o `interval '30 minutes'`
      // literal ignorava `SESSION_IDLE_MINUTES`, que `createSession` respeita.
      const { switchScope } = await import("@/lib/auth/session.js");
      const nova = await switchScope(
        tx,
        { id: cookie, userId: sess.user_id, orgId: "", environmentId: "" },
        orgId,
        envId,
      );
      const novaId = nova.id;

      // FR-047 + FR-006: a troca é auditada na mesma transação. O escopo de
      // DESTINO precisa estar fixado antes — audit_log também está sob RLS, e
      // sem isso o WITH CHECK recusa a linha e derruba a troca inteira.
      await tx`select set_config('app.current_org', ${orgId}, true)`;
      await tx`select set_config('app.current_env', ${envId}, true)`;
      const { recordAudit } = await import("@/lib/audit/writer.js");
      await recordAudit(
        tx,
        { orgId, environmentId: envId },
        {
          action: "session.switch_scope",
          outcome: "sucesso",
          actorId: sess.user_id,
          targetType: "session",
          targetId: novaId,
          params: { to_org: orgId, to_env: envId },
          correlationId: correlation,
        },
      );

      const response = NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE });
      response.cookies.set({
        name: "netops_session",
        value: novaId,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
      });
      return response;
    });
  } catch (err) {
    const { log } = await import("@/lib/observability/logger.js");
    log.error("falha na troca de escopo", err);
    return bad("erro_interno", 500);
  }
}

/** FR-003: lista apenas os pares a que o usuário tem vínculo. */
export async function GET(request: Request): Promise<Response> {
  try {
    const cookie = request.headers
      .get("cookie")
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("netops_session="))
      ?.slice("netops_session=".length);
    if (!cookie) return bad("autenticacao_necessaria", 401);

    const [sess] = await getSql()<{ user_id: string; created_at: Date }[]>`
      select s.user_id, s.created_at from session s join app_user u on u.id = s.user_id
       where s.id = ${cookie} and u.status = 'ativo'
         and s.revoked_at is null and s.expires_at > now()`;
    if (!sess) return bad("autenticacao_necessaria", 401);
    const { sessaoPassouTetoAbsoluto } = await import("@/lib/auth/session.js");
    if (sessaoPassouTetoAbsoluto(sess.created_at)) {
      return bad("autenticacao_necessaria", 401);
    }

    // Mesma razão do login: listar os pares acontece FORA de qualquer par.
    // Não revela existência de organizações às quais o usuário não pertence.
    const rows = await getSql()<
      {
        org_id: string;
        environment_id: string;
        role: string;
        org_name: string;
        env_name: string;
        env_slug: string;
      }[]
    >`
      select org_id, environment_id, role, org_name, env_name, env_slug
        from user_scopes_detail(${sess.user_id})`;

    return NextResponse.json(
      {
        scopes: rows.map((r) => ({
          org_id: r.org_id,
          environment_id: r.environment_id,
          role: r.role,
          org_name: r.org_name,
          env_name: r.env_name,
          env_slug: r.env_slug,
        })),
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    const { log } = await import("@/lib/observability/logger.js");
    log.error("falha na leitura de escopos", err);
    return bad("erro_interno", 500);
  }
}
