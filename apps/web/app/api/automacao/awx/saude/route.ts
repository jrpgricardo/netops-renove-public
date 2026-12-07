import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { probeAwxHealth } from "@/lib/automacao/awx-health.js";

/**
 * Incremento 6 (T1022) · `GET /api/automacao/awx/saude`.
 *
 * Só metadado operacional (status, version_pin, label, last_health_at).
 * `probeAwxHealth` nunca devolve `AWX_BASE_URL`/`AWX_TOKEN` — a rota também
 * não os lê nem os repassa (SR-114).
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.awx.health.read");
    if (denied) return denied;
    try {
      const health = await probeAwxHealth(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
      );
      return NextResponse.json(health, {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof DomainError) {
        return NextResponse.json(
          { error: err.code, code: err.code },
          { status: err.status },
        );
      }
      throw err;
    }
  });
}
