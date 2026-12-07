import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, type RequestContext } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { vaultFromEnv } from "@/lib/vault/client.js";
import type { DesfechoReferencia, Vault } from "@/lib/vault/client.js";

/**
 * T140 · Preflight (FR-035, SR-008).
 *
 * Confirma que a plataforma **poderia** agir: a referência de credencial existe
 * e a política do cofre autoriza. **Não lê nem materializa o valor, e não abre
 * conexão com equipamento.**
 *
 * RESOLVIDO NA APLICAÇÃO, não no worker. Desde a revisão de isolamento de
 * 2026-08-27 o worker não alcança o cofre (ADR-0010), e a aplicação já tem o
 * cliente sem caminho de leitura desde o 1A.1. Encaminhar ao worker exigiria uma
 * rota interna nova só para ele consultar o cofre por procuração — mais peças
 * para chegar ao mesmo desfecho.
 *
 * OS QUATRO DESFECHOS SÃO DISTINTOS por decisão de FR-035. "Política negou" e
 * "cofre indisponível" pedem ações opostas: uma é ajuste de permissão, a outra é
 * olhar o serviço. Apresentá-las igual manda o operador para o diagnóstico
 * errado, que é o custo que a distinção existe para evitar.
 */

const Entrada = z.object({
  credential_id: z.string().uuid(),
  /** Versão cuja EXISTÊNCIA será verificada — nunca lida. */
  vault_version: z.number().int().positive().optional(),
});

type Desfecho = DesfechoReferencia["outcome"];

/** Rótulo textual pronto para a interface (Princípio VII). */
const ROTULOS: Readonly<Record<Desfecho, string>> = {
  apto: "apto — a referência existe e a política autoriza; o valor não foi lido",
  referencia_inexistente:
    "referência inexistente — a credencial não está no cofre, ou a versão foi destruída",
  politica_negou:
    "política negou — o cofre respondeu, e respondeu que não; ajuste a permissão, não o serviço",
  cofre_indisponivel:
    "cofre indisponível — o serviço não respondeu; verifique o cofre antes de mexer em permissão",
};

export async function POST(request: Request): Promise<NextResponse> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "preflight.run");
    if (negado) return negado;

    // `readJson` devolve `unknown` e converte JSON malformado em 400
    // sanitizado; o zod é quem valida a forma, e o erro dele não é propagado.
    const bruto = await readJson(request);
    const analise = Entrada.safeParse(bruto);
    if (!analise.success) {
      return NextResponse.json(
        { error: "requisicao_invalida" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const corpo = analise.data;

    // Metadados da credencial: o caminho no cofre vem do BANCO, sob RLS pelo
    // par. O chamador informa o identificador, nunca o caminho — aceitar o
    // caminho permitiria pedir preflight sobre credencial de outra organização.
    const [credencial] = await tx<{ vault_path: string; alias: string }[]>`
      select vault_path, alias from credential where id = ${corpo.credential_id}`;

    if (!credencial) {
      // Fora do escopo ativo a RLS devolve conjunto vazio, e o desfecho é o
      // mesmo de credencial inexistente: resposta cega, sem revelar que o
      // recurso existe noutro par.
      return responder(tx, ctx, corpo.credential_id, { outcome: "referencia_inexistente" });
    }

    const cofre: Vault = vaultFromEnv();
    const desfecho = await cofre.checkReference(credencial.vault_path, corpo.vault_version);
    return responder(tx, ctx, corpo.credential_id, desfecho);
  });
}

async function responder(
  tx: import("postgres").TransactionSql,
  ctx: RequestContext,
  credentialId: string,
  desfecho: DesfechoReferencia,
): Promise<NextResponse> {
  const inicio = performance.now();

  await auditedOperation(
    tx,
    { orgId: ctx.orgId, environmentId: ctx.environmentId },
    {
      action: "preflight.run",
      outcome: desfecho.outcome === "apto" ? "sucesso" : "falha",
      actorId: ctx.userId,
      correlationId: ctx.correlationId,
      // Só o que a lista de permissão declara: identificador, desfecho e
      // duração. Nenhum caminho de cofre, nenhum apelido, nenhum valor.
      params: {
        credential_id: credentialId,
        outcome: desfecho.outcome,
        duration_ms: Math.round(performance.now() - inicio),
      },
    },
    (t) => t`select 1`,
  );

  return NextResponse.json(
    {
      credential_id: credentialId,
      outcome: desfecho.outcome,
      label: ROTULOS[desfecho.outcome],
      // O número de versões só aparece quando apto: dizer "0 versões" para uma
      // referência inexistente confirmaria que o caminho existe.
      ...(desfecho.outcome === "apto" ? { versions: desfecho.versoes } : {}),
      checked_at: new Date().toISOString(),
    },
    {
      // 200 mesmo nos desfechos negativos: o preflight CONCLUIU, e o resultado
      // é a informação. Um 4xx diria que a pergunta estava errada.
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
