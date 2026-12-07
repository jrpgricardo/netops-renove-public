import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";

/**
 * T1077 · Homologação de playbook — gate obrigatório de `content_hash`.
 *
 * A tabela `automation_playbook` é populada por migração/seed (0043). Esta
 * função é o gate de ESCRITA que transiciona `homologation_status` para
 * `'homologado'` — exatamente como a nota em `alignment.ts` exigia:
 *
 *   "Quando essa rota de publicação/homologação for implementada, ela DEVE
 *    exigir `content_hash` (SHA-256 não vazio) como pré-condição para
 *    transicionar `homologation_status` para `'homologado'`."
 *
 * Regras (D-6-04, FR-115):
 *   1. `content_hash` é obrigatório e não vazio — 422 se ausente.
 *   2. Playbook não encontrado no par org+ambiente → 404.
 *   3. Playbook já homologado → idempotente: 200 com o estado atual.
 *   4. `lab_only` pode ser true (piloto lab) ou false (alvo real) — a trava
 *      de inventário lab aplica-se só quando `lab_only=true` (pré-check).
 *   5. Auditoria gravada na mesma transação (fail-closed).
 *
 * Permissão RBAC da rota: `automation.catalog.publish` (authorize).
 * Evento na trilha: `automation.catalog.published` — past-tense admitido pelo
 * CHECK `audit_log_automation_action_check` (0039/0043). Gravar `publish` na
 * trilha viola o CHECK e aborta a TX (B-035).
 *
 * `content_hash` não é validado como SHA-256 aqui — o caller (rota) valida
 * o formato antes; esta função só rejeita string vazia/nula.
 */

export type HomologacaoResult = {
  playbook_id: string;
  homologation_status: "homologado";
  content_hash: string;
  homologated_at: Date;
};

type PlaybookRow = {
  id: string;
  homologation_status: string;
  lab_only: boolean;
  content_hash: string | null;
  active: boolean;
  slug: string;
  version: number;
  risk: string;
  rollback_declared: boolean;
  command_class: string;
};

function paramsPublicados(
  playbook: PlaybookRow,
  contentHash: string,
  extras?: { idempotente?: boolean },
): Record<string, unknown> {
  return {
    playbook_id: playbook.id,
    slug: playbook.slug,
    version: playbook.version,
    risk: playbook.risk,
    rollback_declared: playbook.rollback_declared,
    command_class: playbook.command_class,
    content_hash: contentHash,
    ...(extras?.idempotente ? { idempotente: true } : {}),
  };
}

export async function homologarPlaybook(
  tx: postgres.TransactionSql,
  escopo: Scope,
  playbookId: string,
  contentHash: string,
  actorId: string,
  correlationId: string,
): Promise<HomologacaoResult> {
  // Gate de escrita: content_hash nunca vazio (D-6-04 A).
  if (!contentHash || contentHash.trim().length === 0) {
    throw new DomainError(422, "content_hash_obrigatorio");
  }

  const [playbook] = await tx<PlaybookRow[]>`
    select id, homologation_status, lab_only, content_hash, active,
           slug, version, risk, rollback_declared, command_class
      from automation_playbook
     where id = ${playbookId}
       and org_id = ${escopo.orgId}
       and environment_id = ${escopo.environmentId}`;

  if (!playbook) throw new DomainError(404, "playbook_nao_catalogado");

  // Homologação exige content_hash (acima). lab_only=false é permitido para
  // escrita em equipamentos reais com os demais gates (aprovação/SoD/pré-check).

  // Idempotente: já homologado com o mesmo hash — devolve o estado atual.
  if (
    playbook.homologation_status === "homologado" &&
    playbook.content_hash === contentHash
  ) {
    const now = new Date();
    await recordAudit(tx, escopo, {
      action: "automation.catalog.published",
      outcome: "sucesso",
      actorId,
      targetType: "automation_playbook",
      targetId: playbookId,
      params: paramsPublicados(playbook, contentHash, { idempotente: true }),
      correlationId,
    });
    return {
      playbook_id: playbookId,
      homologation_status: "homologado",
      content_hash: contentHash,
      homologated_at: now,
    };
  }

  const homologatedAt = new Date();
  await tx`
    update automation_playbook
       set homologation_status = 'homologado',
           content_hash        = ${contentHash},
           updated_at          = ${homologatedAt}
     where id             = ${playbookId}
       and org_id         = ${escopo.orgId}
       and environment_id = ${escopo.environmentId}`;

  await recordAudit(tx, escopo, {
    action: "automation.catalog.published",
    outcome: "sucesso",
    actorId,
    targetType: "automation_playbook",
    targetId: playbookId,
    params: paramsPublicados(playbook, contentHash),
    correlationId,
  });

  return {
    playbook_id: playbookId,
    homologation_status: "homologado",
    content_hash: contentHash,
    homologated_at: homologatedAt,
  };
}
