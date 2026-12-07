import { NextResponse } from "next/server";
import { authorize, readJson } from "@/lib/api/guard.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { z } from "zod";
import {
  ConectorInvalidoError,
  atualizarConector,
  buscarConector,
  historicoDeVerificacoes,
  timeoutEfetivo,
} from "@/lib/connectors/registry.js";
import { sql } from "@/lib/db/client.js";

/** T326 · Um conector: leitura com histórico recente, e atualização. */

const semCache = { "Cache-Control": "no-store" } as const;

const alteracao = z.object({
  baseUrl: z.string().min(8).max(2048).optional(),
  credentialId: z.string().uuid().optional(),
  timeoutMs: z.number().int().min(500).max(30_000).optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "connector.read");
    if (negado) return negado;

    const conector = await buscarConector(tx, id);
    // A RLS já recortou: "não é seu" e "não existe" chegam aqui iguais, e a
    // resposta é a mesma nos dois casos — distingui-las contaria ao chamador
    // que o identificador existe em outro tenant.
    if (!conector) throw new DomainError(404, "conector_nao_encontrado");

    const historico = await historicoDeVerificacoes(tx, id);
    // Os dois números, e não só um: o operador precisa distinguir "este conector
    // fixou 8s" de "este conector herda os 5s do ambiente". Mostrar só o
    // efetivo faria a mudança do padrão do ambiente parecer não ter surtido
    // efeito em quem sobrepõe.
    const efetivo = await timeoutEfetivo(tx, id);
    return NextResponse.json(
      {
        id: conector.id,
        kind: conector.kind,
        base_url: conector.baseUrl,
        credential_id: conector.credentialId,
        status: conector.status,
        timeout_ms: conector.timeoutMs,
        effective_timeout_ms: efetivo,
        timeout_inherited: conector.timeoutMs === null,
        consecutive_failures: conector.consecutiveFailures,
        last_check_at: conector.lastCheckAt,
        last_state: conector.lastState,
        checks: historico.map((h) => ({
          id: h.id,
          state: h.state,
          checked_at: h.checkedAt,
          duration_ms: h.durationMs,
          // Já sanitizado desde o worker. Não há caminho para o texto bruto.
          sanitized_error: h.sanitizedError,
        })),
      },
      { headers: semCache },
    );
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "connector.update");
    if (negado) return negado;

    const parsed = alteracao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");

    try {
      const conector = await atualizarConector(
        tx,
        { orgId: ctx.orgId, environmentId: ctx.environmentId },
        ctx.userId,
        ctx.correlationId,
        id,
        parsed.data,
      );
      if (!conector) throw new DomainError(404, "conector_nao_encontrado");
      return NextResponse.json(
        { id: conector.id, base_url: conector.baseUrl, timeout_ms: conector.timeoutMs },
        { headers: semCache },
      );
    } catch (erro) {
      if (erro instanceof ConectorInvalidoError) {
        throw new DomainError(422, `endereco_invalido:${erro.motivo}`);
      }
      throw erro;
    }
  });
}
