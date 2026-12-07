import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { getPlaybook } from "@/lib/automacao/catalog.js";

/**
 * GET /api/automacao/catalogo/playbooks/{id} — um playbook do par ativo.
 * Permissão: automation.catalog.read. Sem segredo e sem id de template AWX.
 */

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.catalog.read");
    if (denied) return denied;

    const playbookId = (await params).id;
    if (!z.string().uuid().safeParse(playbookId).success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }

    try {
      const playbook = await getPlaybook(tx, playbookId);
      return NextResponse.json(playbook, {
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
