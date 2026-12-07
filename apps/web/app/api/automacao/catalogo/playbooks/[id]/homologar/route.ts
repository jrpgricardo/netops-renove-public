import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize } from "@/lib/api/guard.js";
import { homologarPlaybook } from "@/lib/automacao/publish-playbook.js";

/**
 * T1077 · `POST /api/automacao/catalogo/playbooks/{id}/homologar`.
 *
 * Transiciona `homologation_status` para `'homologado'` exigindo
 * `content_hash` SHA-256 não vazio (D-6-04, FR-115). Nunca permite homologar
 * sem hash ancorado — é esse hash que `alignment.ts` valida em `hash_matches`.
 *
 * Permissão RBAC: `automation.catalog.publish` (só `admin_plataforma`).
 * Evento de trilha (via `homologarPlaybook`): `automation.catalog.published`
 * — past-tense admitido pelo CHECK de `audit_log` (B-035).
 */

const SHA256_REGEX = /^[a-f0-9]{64}$/i;

const bodySchema = z.object({
  /** SHA-256 hexadecimal do conteúdo do playbook Ansible (.yml). */
  content_hash: z
    .string()
    .min(1, "content_hash não pode ser vazio")
    .regex(SHA256_REGEX, "content_hash deve ser SHA-256 hexadecimal (64 chars)"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const denied = await authorize(tx, ctx, "automation.catalog.publish");
    if (denied) return denied;

    const playbookId = (await params).id;
    if (!z.string().uuid().safeParse(playbookId).success) {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "requisicao_malformada", code: "requisicao_malformada" },
        { status: 400 },
      );
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "content_hash_obrigatorio",
          code: "content_hash_obrigatorio",
          detail: parsed.error.issues.map((i) => i.message).join("; "),
        },
        { status: 422 },
      );
    }

    try {
      const result = await homologarPlaybook(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        playbookId,
        parsed.data.content_hash,
        ctx.userId,
        ctx.correlationId,
      );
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
