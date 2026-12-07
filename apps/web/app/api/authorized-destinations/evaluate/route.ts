import { NextResponse } from "next/server";
import { z } from "zod";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { avaliarNoEscopo } from "@/lib/destinations/manage.js";
import { sql } from "@/lib/db/client.js";

const semCache = { "Cache-Control": "no-store" } as const;

const corpo = z.object({
  host: z.string().min(1),
  resolved_addresses: z.array(z.string()).optional(),
  resolution_failed: z.boolean().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "destination.read");
    if (negado) return negado;
    const parsed = corpo.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const opcoes: { resolvedAddresses?: string[]; resolutionFailed?: boolean } = {};
    if (parsed.data.resolved_addresses !== undefined) {
      opcoes.resolvedAddresses = parsed.data.resolved_addresses;
    }
    if (parsed.data.resolution_failed !== undefined) {
      opcoes.resolutionFailed = parsed.data.resolution_failed;
    }
    const r = await avaliarNoEscopo(tx, parsed.data.host, opcoes);
    return NextResponse.json(
      {
        covered: r.covered,
        matched_entry: r.covered === true ? r.matchedEntry : null,
        resolved_addresses: r.resolvedAddresses,
        policy_conflict: r.policyConflict,
      },
      { headers: semCache },
    );
  });
}
