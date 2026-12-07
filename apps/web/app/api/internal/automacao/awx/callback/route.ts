import { readdirSync, readFileSync } from "node:fs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "@/lib/db/client.js";
import { DomainError } from "@/lib/api/session.js";
import { recordSystemAudit } from "@/lib/audit/writer.js";
import { identidadeDoSocket } from "@/lib/identity/mtls-context.js";
import { verificarClaimAwxCallback, lerChavesPublicas } from "@/lib/identity/claim-verify.js";
import { verifyServiceIdentity } from "@/lib/identity/verify.js";
import { aplicarCallbackAwx, dispararRollbackAutomatico } from "@/lib/automacao/executions.js";

/**
 * T932 · Callback AWX — mTLS + claim (D-5-B-09 A, ADR-0030).
 * Sem cookie de usuário. `org_id` no JSON é ignorado (SR-099).
 */

const EXECUTION_STATUS = z.enum([
  "enfileirado",
  "precheck",
  "em_execucao",
  "pos_checagem",
  "sucesso",
  "sucesso_parcial",
  "falhou",
  "pos_checagem_falhou",
  "cancelado",
  "rollback_pendente",
  "rollback_em_execucao",
  "rollback_concluido",
  "rollback_falhou",
]);

const Corpo = z.object({
  execution_id: z.string().uuid(),
  awx_job_id: z.string().min(1),
  status: EXECUTION_STATUS,
  partial_targets: z.record(z.unknown()).nullish(),
  org_id: z.string().optional(),
});

const semCache = { "Cache-Control": "no-store" } as const;
const CABECALHO_CLAIM = "x-service-claim";
const ACAO = "awx.callback";

const erro = (codigo: string, status: number) =>
  NextResponse.json({ error: codigo }, { status, headers: semCache });

function escopoDaClaim(
  request: Request,
  executionId: string,
):
  | { ok: true; escopo: { orgId: string; environmentId: string }; sujeito: string }
  | { ok: false; motivo: string } {
  const token = request.headers.get(CABECALHO_CLAIM);
  if (!token) return { ok: false, motivo: "claim_ausente" };

  const dir = process.env.CLAIM_KEYS_DIR;
  // Opção A: audiência própria — NUNCA CLAIM_AUDIENCE do worker.
  const audiencia = process.env.AWX_CALLBACK_CLAIM_AUDIENCE;
  if (!dir || !audiencia) return { ok: false, motivo: "verificacao_indisponivel" };

  const chaves = lerChavesPublicas(dir, readdirSync, (c) => readFileSync(c, "utf8"));
  const r = verificarClaimAwxCallback(token, chaves, audiencia, executionId);
  if (!r.ok) return { ok: false, motivo: r.motivo };
  if (!r.claim.escopo) return { ok: false, motivo: "escopo_ausente" };

  return {
    ok: true,
    escopo: r.claim.escopo,
    sujeito: r.claim.sujeito,
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  const apresentado = identidadeDoSocket(request);
  if (!apresentado) return erro("canal_nao_autenticado", 401);

  const bruto: unknown = await request.json().catch(() => null);
  const analise = Corpo.safeParse(bruto);
  if (!analise.success) return erro("evento_malformado", 422);
  const body = analise.data;

  const resposta = await sql.begin(async (tx) => {
    const identidade = await verifyServiceIdentity(tx, apresentado, ACAO);
    if (!identidade.ok) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: body.execution_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: identidade.reason,
        },
      });
      return erro(
        identidade.reason === "acao_nao_autorizada" ? "nao_autorizado" : "identidade_recusada",
        identidade.reason === "acao_nao_autorizada" ? 403 : 401,
      );
    }

    const daClaim = escopoDaClaim(request, body.execution_id);
    if (!daClaim.ok) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: body.execution_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: daClaim.motivo,
        },
      });
      return erro("claim_invalida", 401);
    }

    if (daClaim.sujeito !== identidade.name) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: body.execution_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: "sujeito_divergente",
        },
      });
      return erro("claim_invalida", 401);
    }

    // Escopo da CLAIM — `body.org_id` nunca fixa tenant.
    await tx`select set_config('app.current_org', ${daClaim.escopo.orgId}, true),
                    set_config('app.current_env', ${daClaim.escopo.environmentId}, true)`;

    const [par] = await tx<{ existe: boolean }[]>`
      select true as existe
        from environment e
        join organization o on o.id = e.org_id
       where e.id = ${daClaim.escopo.environmentId}
         and e.org_id = ${daClaim.escopo.orgId}`;
    if (!par) {
      await recordSystemAudit(tx, {
        action: "worker.identity_rejected",
        outcome: "negado",
        actorId: null,
        correlationId: body.execution_id,
        params: {
          subject_dn: apresentado.subjectDn,
          fingerprint_sha256: apresentado.fingerprintSha256,
          reason: "escopo_inexistente",
        },
      });
      return erro("escopo_inexistente", 422);
    }

    try {
      return await aplicarCallbackAwx(tx, daClaim.escopo, {
        execution_id: body.execution_id,
        awx_job_id: body.awx_job_id,
        status: body.status,
        partial_targets: body.partial_targets ?? null,
        org_id: body.org_id,
      });
    } catch (e) {
      if (e instanceof DomainError) {
        return erro(e.code, e.status);
      }
      throw e;
    }
  });

  if (resposta instanceof NextResponse) return resposta;
  if (resposta) await dispararRollbackAutomatico(sql, resposta);
  return new NextResponse(null, { status: 204, headers: semCache });
}
