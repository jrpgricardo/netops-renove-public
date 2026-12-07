import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { listPlaybooks, parseListPlaybooksQuery } from "@/lib/automacao/catalog.js";

/**
 * GET /api/automacao/catalogo/playbooks — lista playbooks do par org+ambiente
 * (D-7-08). Permissão: `automation.catalog.read`. Sem segredos.
 */

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.catalog.read");
    if (denied) return denied;

    try {
      const filters = parseListPlaybooksQuery(new URL(request.url));
      const result = await listPlaybooks(tx, filters);
      return NextResponse.json(result, {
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
