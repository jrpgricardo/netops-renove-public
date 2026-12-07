import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { withRequestContext, DomainError } from "@/lib/api/session.js";
import { authorize, readJson } from "@/lib/api/guard.js";
import { auditedOperation } from "@/lib/audit/writer.js";
import { lerAllowlist, validarDestino } from "@/lib/alerting/allowlist.js";

/**
 * T172 · Destinos de alerta por webhook (FR-043, ADR-0011).
 *
 * Sob **`webhook.manage`**, permissão própria e NÃO `org.update`. Apontar para
 * onde a plataforma inicia conexão de saída é risco distinto de editar a
 * organização; misturá-los daria, a quem corrige um fuso horário, a capacidade
 * de redirecionar todos os alertas.
 *
 * O SEGREDO DE ASSINATURA NUNCA APARECE. A rota trabalha com `secret_ref` — o
 * caminho no cofre —, e não existe caminho de leitura do valor, aqui nem em
 * lugar nenhum da aplicação. Trocar o segredo é rotação, jamais leitura.
 */

const criacao = z.object({
  url: z.string().min(1).max(2000),
  secretRef: z.string().min(1).max(500),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
  maxAttempts: z.number().int().positive().max(10).optional(),
});

const edicao = z.object({
  id: z.string().uuid(),
  url: z.string().min(1).max(2000).optional(),
  status: z.enum(["ativo", "desativado"]).optional(),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
  maxAttempts: z.number().int().positive().max(10).optional(),
});

export async function GET(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "webhook.manage");
    if (negado) return negado;

    const linhas = await tx<
      {
        id: string; url: string; secret_ref: string; status: string;
        timeout_ms: number; max_attempts: number;
      }[]
    >`select id, url, secret_ref, status, timeout_ms, max_attempts
        from webhook_endpoint order by created_at`;

    return NextResponse.json(
      {
        endpoints: linhas.map((l) => ({
          id: l.id,
          url: l.url,
          // A REFERÊNCIA, nunca o valor. Um campo `secret` nesta resposta seria
          // o caminho de leitura que a plataforma não tem.
          secret_ref: l.secret_ref,
          status: l.status,
          timeout_ms: l.timeout_ms,
          max_attempts: l.max_attempts,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "webhook.manage");
    if (negado) return negado;

    const parsed = criacao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { url, secretRef, timeoutMs, maxAttempts } = parsed.data;

    const veredito = validarDestino(url, lerAllowlist());
    if (!veredito.ok) {
      // Código próprio por motivo: "não é HTTPS" e "host não está na lista"
      // pedem ações diferentes de quem configura.
      throw new DomainError(422, `destino_recusado:${veredito.motivo}`);
    }

    let criado: { id: string } | undefined;
    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "webhook.manage",
        actorId: ctx.userId,
        targetType: "webhook_endpoint",
        params: { operation: "create", host: veredito.host, secret_ref: secretRef },
        correlationId: ctx.correlationId,
      },
      async (t) => {
        const [linha] = await t<{ id: string }[]>`
          insert into webhook_endpoint
            (org_id, environment_id, url, secret_ref, timeout_ms, max_attempts)
          values (${ctx.orgId}, ${ctx.environmentId}, ${url}, ${secretRef},
                  ${timeoutMs ?? 5000}, ${maxAttempts ?? 5})
          returning id`;
        criado = linha;
      },
    );

    return NextResponse.json(
      { id: criado!.id, url, status: "ativo" },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function PUT(request: Request): Promise<Response> {
  return withRequestContext(sql, request, async (tx, ctx) => {
    const negado = await authorize(tx, ctx, "webhook.manage");
    if (negado) return negado;

    const parsed = edicao.safeParse(await readJson(request));
    if (!parsed.success) throw new DomainError(400, "requisicao_malformada");
    const { id, url, status, timeoutMs, maxAttempts } = parsed.data;

    let host: string | null = null;
    if (url !== undefined) {
      const veredito = validarDestino(url, lerAllowlist());
      if (!veredito.ok) throw new DomainError(422, `destino_recusado:${veredito.motivo}`);
      host = veredito.host;
    }

    // A RLS recorta: não encontrar significa "não é seu OU não existe", e a
    // resposta é a mesma nos dois casos.
    const [atual] = await tx<{ id: string }[]>`
      select id from webhook_endpoint where id = ${id} for update`;
    if (!atual) throw new DomainError(404, "destino_nao_encontrado");

    await auditedOperation(
      tx,
      { orgId: ctx.orgId, environmentId: ctx.environmentId },
      {
        action: "webhook.manage",
        actorId: ctx.userId,
        targetType: "webhook_endpoint",
        targetId: id,
        params: { operation: status === "desativado" ? "disable" : "update", host },
        correlationId: ctx.correlationId,
      },
      (t) => t`
        update webhook_endpoint
           set url          = coalesce(${url ?? null}, url),
               status       = coalesce(${status ?? null}, status),
               timeout_ms   = coalesce(${timeoutMs ?? null}, timeout_ms),
               max_attempts = coalesce(${maxAttempts ?? null}, max_attempts),
               updated_at   = now()
         where id = ${id}`,
    );

    return NextResponse.json(
      { id, updated: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
