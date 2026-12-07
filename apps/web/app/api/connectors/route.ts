import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import {
  ConectorInvalidoError,
  entradaDeConector,
  listarConectores,
  registrarConector,
} from "@/lib/connectors/registry.js";
import { sql } from "@/lib/db/client.js";

/**
 * T326 · Conectores (FR-027).
 *
 * **`connector.read` e `connector.create` são permissões distintas.** Quem
 * acompanha a saúde precisa ver quais conectores existem e como estão; registrar
 * um conector é apontar a plataforma para um endereço da rede do cliente e
 * associá-lo a uma credencial — decisão de plataforma, não de acompanhamento.
 *
 * **Não existe rota de sincronização, importação, backup ou alteração de
 * configuração neste arquivo, e não deve existir.** A ausência é verificada por
 * `connector-absences.spec.ts` (FR-031, SR-017): declarar em prosa que algo não
 * existe envelhece mal; um teste que falha quando alguém adiciona, não.
 */

const semCache = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "connector.read");
    if (negado) return negado;

    const incluirArquivados =
      new URL(request.url).searchParams.get("incluir_arquivados") === "true";
    const conectores = await listarConectores(tx, incluirArquivados);

    return NextResponse.json(
      {
        connectors: conectores.map((c) => ({
          id: c.id,
          kind: c.kind,
          base_url: c.baseUrl,
          credential_id: c.credentialId,
          status: c.status,
          timeout_ms: c.timeoutMs,
          consecutive_failures: c.consecutiveFailures,
          last_check_at: c.lastCheckAt,
          last_state: c.lastState,
        })),
      },
      { headers: semCache },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "connector.create");
    if (negado) return negado;

    const parsed = entradaDeConector.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    try {
      const conector = await registrarConector(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        parsed.data,
      );
      return NextResponse.json(
        { id: conector.id, kind: conector.kind, base_url: conector.baseUrl, status: conector.status },
        { status: 201, headers: semCache },
      );
    } catch (erro) {
      // O motivo viaja; o ENDEREÇO recusado não. Ecoá-lo devolveria a
      // credencial embutida na resposta HTTP, no log de acesso e no relato do
      // chamado — três lugares fora do cofre (SR-014).
      if (erro instanceof ConectorInvalidoError) {
        throw new DomainError(422, `endereco_invalido:${erro.motivo}`);
      }
      throw erro;
    }
  });
}
