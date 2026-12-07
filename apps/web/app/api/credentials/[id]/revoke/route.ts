import { NextResponse } from "next/server";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { VaultError } from "@/lib/vault/client.js";
import { getVault } from "@/lib/vault/provider.js";
import { revokeCredential, ConfirmationRequiredError } from "@/lib/vault/revoke.js";
import { invalidarVereditoPorCredencial } from "@/lib/devices/registry.js";

/**
 * T056/T057 · Revogação irreversível (FR-025, FR-051).
 *
 * Duas chamadas por desenho, não por acidente de API:
 *
 *   POST sem `confirmed`  → 409 com o resumo do que será destruído e a
 *                           advertência de que não há desfazer;
 *   POST com `confirmed: true` → destrói.
 *
 * O resumo não é decorativo: FR-051 exige confirmação EXPLÍCITA e advertida, e
 * uma confirmação só é informada se quem confirma viu apelido, escopo, método
 * e impacto antes. Um cliente que quisesse pular a etapa teria de mandar
 * `confirmed: true` na primeira chamada — o que é, ele próprio, um ato
 * deliberado, e fica registrado como tal na trilha.
 *
 * Nenhum dos dois caminhos exibe segredo. Não há como: o cliente do cofre não
 * tem função de leitura.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;

  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "credential.revoke");
    if (negado) return negado;

    const body = (await readJson(request)) as { confirmed?: unknown };
    const vault = getVault();

    try {
      const r = await revokeCredential(tx, vault, {
        credentialId: id,
        confirmed: body.confirmed,
        actorId: ctx.userId,
        correlationId: ctx.correlationId,
      });
      await invalidarVereditoPorCredencial(tx, id);
      return NextResponse.json(
        { id: r.credentialId, revoked: true, vault_versions_destroyed: r.versionsDestroyed },
        { headers: NO_STORE },
      );
    } catch (err) {
      if (err instanceof ConfirmationRequiredError) {
        return NextResponse.json(
          {
            error: "confirmacao_necessaria",
            irreversible: true,
            warning: err.briefing.warning,
            credential: {
              id: err.briefing.credentialId,
              alias: err.briefing.alias,
              auth_method: err.briefing.authMethod,
              method_label: err.briefing.methodLabel,
              environment_slug: err.briefing.environmentSlug,
              owner_login: err.briefing.ownerLogin,
              current_version: err.briefing.currentVersion,
              created_at: err.briefing.createdAt,
            },
          },
          { status: 409, headers: NO_STORE },
        );
      }
      if (err instanceof VaultError) {
        if (err.kind === "nao_encontrado") throw new DomainError(404, "nao_encontrado");
        if (err.kind === "invalido") throw new DomainError(409, "credencial_revogada");
        throw new DomainError(502, "cofre_indisponivel");
      }
      throw err;
    }
  });
}
