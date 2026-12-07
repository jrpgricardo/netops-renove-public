import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { SESSION_COOKIE, readSessionCookie } from "@/lib/api/session.js";
import { recordAudit } from "@/lib/audit/writer.js";
import { revokeSession } from "@/lib/auth/session.js";
import { resolveCorrelation, CORRELATION_HEADER } from "@/lib/observability/correlation.js";

/**
 * Logout (FR-006, FR-007).
 *
 * Não passa por `withRequestContext`: sair precisa funcionar mesmo com a
 * sessão já expirada ou o perfil já removido. A resposta é 204 em todos os
 * casos — dizer "essa sessão não existia" transformaria o logout em oráculo.
 */
export async function POST(request: Request): Promise<Response> {
  const correlation = resolveCorrelation(request.headers.get(CORRELATION_HEADER));
  const sessionId = readSessionCookie(request);

  if (sessionId) {
    await sql.begin(async (tx) => {
      const [sess] = await tx<
        { user_id: string; active_org_id: string; active_env_id: string }[]
      >`select user_id, active_org_id, active_env_id from session where id = ${sessionId}`;
      if (!sess) return;

      await tx`select set_config('app.current_org', ${sess.active_org_id}, true)`;
      await tx`select set_config('app.current_env', ${sess.active_env_id}, true)`;
      await revokeSession(tx, sessionId);
      await recordAudit(
        tx,
        { orgId: sess.active_org_id, environmentId: sess.active_env_id },
        {
          action: "auth.logout",
          outcome: "sucesso",
          actorId: sess.user_id,
          targetType: "session",
          targetId: sessionId,
          correlationId: correlation.id,
        },
      );
    });
  }

  const response = new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", [CORRELATION_HEADER]: correlation.id },
  });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
