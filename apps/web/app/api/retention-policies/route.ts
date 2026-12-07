import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import {
  TIPOS_ACEITOS, ehTipoAceito, prazoVigente, definirPrazo,
} from "@/lib/retention/policy.js";

/**
 * T048 · Consulta do prazo de retenção vigente (FR-016).
 *
 * Leitura por `retention.read`; alteração por `org.update`, que é permissão de
 * Administrador. A sobrescrita por TIPO DE DADO pertence ao 1A.2 — aqui o
 * prazo é um só, o de evento de auditoria.
 *
 * A resposta informa a ORIGEM do prazo, não só o número: a organização pode
 * herdar o padrão de 90 dias sem nunca ter definido política própria, e quem
 * decide sobre retenção precisa saber se está lendo uma decisão ou um default.
 */
export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "retention.read");
    if (negado) return negado;

    // `scope_kind` é opcional e o padrão continua sendo a trilha: um cliente do
    // 1A.1 que não conhece o parâmetro recebe exatamente o que recebia.
    const pedido = new URL(request.url).searchParams.get("scope_kind") ?? "audit_event";
    if (!ehTipoAceito(pedido)) throw new DomainError(422, "tipo_de_retencao_invalido");

    const vigente = await prazoVigente(tx, pedido);
    const dias = vigente.retentionDays;
    const politica = vigente.origem === "politica_da_organizacao";

    return NextResponse.json(
      {
        scope_kind: pedido,
        retention_days: dias,
        source: vigente.origem,
        // Rótulo textual pronto para a interface (Princípio VII): a tela não
        // precisa reinventar como dizer de onde veio o número.
        label: politica
          ? `${dias} dias — política definida para esta organização`
          : `${dias} dias — padrão da organização, sem política específica`,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

/**
 * T070 · Define o prazo de retenção da organização (FR-016).
 *
 * Alterar retenção muda por quanto tempo a trilha sobrevive, então é
 * `org.update` — permissão de Administrador — e não `retention.read`. E é
 * auditado: uma redução de prazo é decisão com consequência probatória, e
 * quem a tomou precisa aparecer na própria trilha que ela encurta.
 *
 * O prazo NÃO reescreve o vencimento de registros já gravados. Cada linha
 * carrega seu `retention_until`, calculado com a política vigente no momento
 * da gravação. Recalcular o passado permitiria encurtar retroativamente a
 * retenção de eventos já existentes — que é exatamente o movimento que uma
 * trilha íntegra precisa impedir.
 */
const entrada = z.object({
  retentionDays: z.number().int().positive().max(3650),
  /**
   * T163 · Opcional, e o padrão é a trilha. Tornar obrigatório quebraria o
   * cliente do 1A.1 sem ganho: quem não sabe do parâmetro está falando da
   * retenção que existia quando o parâmetro não existia.
   *
   * `execution_record` fica FORA do enum de propósito — ele é recusado com
   * código próprio na rota, e não como "requisição malformada": a entidade vai
   * existir no Incremento 2, e quem tentar precisa saber a diferença entre
   * "não existe ainda" e "você escreveu errado".
   */
  scopeKind: z.enum(TIPOS_ACEITOS).optional(),
});

export async function PUT(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    // `retention.update` desde o 1A.2 — a permissão própria da matriz. Era
    // `org.update` no 1A.1, quando a retenção era um campo da organização; com
    // prazos por tipo ela virou decisão própria, e a matriz já a declara assim.
    const negado = await authorize(tx, ctx, "retention.update");
    if (negado) return negado;

    const corpo = await readJson(request);
    // Recusa ANTES do schema: `execution_record` precisa de código próprio, e o
    // enum do zod o reportaria como requisição malformada.
    const tipoBruto = (corpo as { scopeKind?: unknown })?.scopeKind;
    if (typeof tipoBruto === "string" && !ehTipoAceito(tipoBruto)) {
      throw new DomainError(422, "tipo_de_retencao_invalido");
    }

    const parsed = entrada.safeParse(corpo);
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { retentionDays } = parsed.data;
    const scopeKind = parsed.data.scopeKind ?? "audit_event";

    const de = (await prazoVigente(tx, scopeKind)).retentionDays;
    let resultado: Awaited<ReturnType<typeof definirPrazo>> | undefined;

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "org.update",
        actorId: ctx.userId,
        targetType: "retention_policy",
        targetId: ctx.orgId,
        params: {
          org_id: ctx.orgId,
          field: "retention_days",
          scope_kind: scopeKind,
          from: de,
          to: retentionDays,
        },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        resultado = await definirPrazo(t, scopeKind, retentionDays);
      },
    );

    // A tentativa de encurtar É AUDITADA, mesmo sem gravar. Ela é decisão com
    // consequência probatória: quem tentou reduzir a retenção da trilha precisa
    // aparecer nela, e um caminho silencioso convidaria a repetir a tentativa.
    const r = resultado!;
    return NextResponse.json(
      {
        scope_kind: scopeKind,
        retention_days: r.vigente.retentionDays,
        source: r.vigente.origem,
        applied: r.aplicado,
        ...(r.aplicado
          ? {}
          : {
              reason: r.motivo,
              label:
                `o prazo pedido não encurta a retenção: prevalece ${r.vigente.retentionDays} dias ` +
                "(FR-017 — prevalece sempre o mais longo)",
            }),
        applies_to: "registros gravados a partir de agora; o vencimento dos já existentes não muda",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
