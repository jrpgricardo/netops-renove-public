import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit, type AuditOutcome } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { clienteAwx } from "./awx-client.js";
import { AwxClientError } from "./awx-types.js";

/**
 * T1032 · Gate de drift catálogo × motor AWX (FR-115, D-6-04, D-6-07,
 * `automation_playbook_alignment` — migração 0043).
 *
 * Este é um SNAPSHOT do último gate, não um cache de autorização: o launch
 * revalida na própria transação (data-model.md §automation_playbook_alignment).
 * Três checagens compõem o resultado:
 *
 *   1. `template_found` — o job template ainda existe no motor AWX;
 *   2. `hash_matches` — o catálogo tem hash homologado ancorando o playbook
 *      (a comparação de conteúdo real é do lado do Compose/AWX, não daqui);
 *   3. `inventory_lab_only` — existe ao menos um vínculo de inventário de
 *      laboratório ATIVO no par org+ambiente (D-6-01 A).
 *
 * Falha de rede/motor tem prioridade sobre desalinhamento de catálogo:
 * quando o motor está fora, não há como afirmar nada sobre o template, então
 * o resultado é `motor_indisponivel`, não `awx_drift`.
 *
 * Nota (T1035 item 11): até esta subfase, o código da aplicação não expõe
 * nenhuma rota/função de "publish" de `automation_playbook` — a tabela só é
 * povoada por migração/seed (ver `db/migrations/0043_automacao_awx_real_lab.sql`
 * e os `insert into automation_playbook` nos testes de integração). Quando
 * essa rota de publicação/homologação for implementada, ela DEVE exigir
 * `content_hash` (SHA-256 não vazio) como pré-condição para transicionar
 * `homologation_status` para `'homologado'` — nunca permitir homologar um
 * playbook sem hash ancorado, pois é esse hash que `hash_matches` valida
 * aqui. Registrar essa exigência como gate de escrita, não apenas de leitura.
 */

export type AlignmentResult = "alinhado" | "awx_drift" | "motor_indisponivel";

export type PlaybookAlignment = {
  playbook_id: string;
  result: AlignmentResult;
  template_found: boolean;
  hash_matches: boolean;
  inventory_lab_only: boolean;
  content_hash: string | null;
  checked_at: Date;
};

type PlaybookCatalogRow = {
  id: string;
  awx_job_template_id: string;
  content_hash: string | null;
  homologation_status: string;
  lab_only: boolean;
  active: boolean;
};

export type CheckAlignmentDeps = {
  /** Injeção de teste; produção usa `clienteAwx.assertJobTemplateExists`. */
  assertTemplateExists?: (jobTemplateId: string) => Promise<void>;
};

/** D-6-12 A: tag pinada do motor de laboratório — não é segredo (SR-114). */
const DECLARED_INSTANCE_VERSION_PIN = "netops/awx-lab-api:0.1.0";
const DECLARED_INSTANCE_LABEL = "awx-lab";

/**
 * Get-or-create SOFT do registro de saúde do motor (migração 0043 §2). Uma
 * linha por par org+ambiente; se ausente, declara uma mínima em `declarada`
 * — a apuração de saúde real (`automation.awx.health`, T1021/T1022) é fora
 * deste gate.
 */
async function getOrCreateInstanceId(
  tx: postgres.TransactionSql,
  escopo: Scope,
): Promise<string> {
  const [existente] = await tx<{ id: string }[]>`
    select id
      from automation_awx_instance
     where org_id = ${escopo.orgId}
       and environment_id = ${escopo.environmentId}
     limit 1`;
  if (existente) return existente.id;

  // ON CONFLICT não aborta a transação. O 23505 no INSERT cru deixava o
  // Postgres em estado inválido e o SELECT de recuperação virava HTTP 500.
  const [criado] = await tx<{ id: string }[]>`
    insert into automation_awx_instance
      (org_id, environment_id, label, version_pin, status)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${DECLARED_INSTANCE_LABEL},
       ${DECLARED_INSTANCE_VERSION_PIN}, 'declarada')
    on conflict (org_id, environment_id) do nothing
    returning id`;
  if (criado) return criado.id;

  const [recuperado] = await tx<{ id: string }[]>`
    select id
      from automation_awx_instance
     where org_id = ${escopo.orgId}
       and environment_id = ${escopo.environmentId}
     limit 1`;
  if (!recuperado) throw new Error("automation_awx_instance não persistida");
  return recuperado.id;
}

/** FR-112: pelo menos um vínculo de inventário de laboratório ATIVO no escopo. */
async function hasActiveLabInventoryBinding(
  tx: postgres.TransactionSql,
  escopo: Scope,
): Promise<boolean> {
  const [row] = await tx<{ presente: boolean }[]>`
    select exists(
      select 1
        from automation_inventory_binding
       where org_id = ${escopo.orgId}
         and environment_id = ${escopo.environmentId}
         and active = true
    ) as presente`;
  return Boolean(row?.presente);
}

function auditoriaDoAlinhamento(
  result: AlignmentResult,
): { action: string; outcome: AuditOutcome } {
  if (result === "alinhado") {
    return { action: "automation.catalog.aligned", outcome: "sucesso" };
  }
  if (result === "motor_indisponivel") {
    return { action: "automation.catalog.motor_unavailable", outcome: "falha" };
  }
  return { action: "automation.catalog.drift", outcome: "negado" };
}

export async function checkPlaybookAlignment(
  tx: postgres.TransactionSql,
  escopo: Scope,
  playbookId: string,
  actorId: string | null,
  correlationId: string,
  deps: CheckAlignmentDeps = {},
): Promise<PlaybookAlignment> {
  const [playbook] = await tx<PlaybookCatalogRow[]>`
    select id, awx_job_template_id, content_hash, homologation_status, lab_only, active
      from automation_playbook
     where id = ${playbookId}`;
  if (!playbook) throw new DomainError(404, "playbook_nao_catalogado");

  const instanceId = await getOrCreateInstanceId(tx, escopo);

  const assertTemplateExists =
    deps.assertTemplateExists ?? clienteAwx.assertJobTemplateExists;

  let templateFound = false;
  let motorIndisponivel = false;
  try {
    await assertTemplateExists(playbook.awx_job_template_id);
    templateFound = true;
  } catch (erro) {
    templateFound = false;
    const templateAusente =
      erro instanceof AwxClientError && erro.codigo === "job_template_inexistente";
    // Qualquer falha que não seja "o template não existe" é o motor
    // inalcançável/instável — fail-closed como `motor_indisponivel`, nunca
    // confundido com desalinhamento de catálogo.
    if (!templateAusente) motorIndisponivel = true;
  }

  // Hash: o catálogo precisa ancorar um SHA-256 homologado (D-6-04 A). A
  // comparação byte-a-byte do conteúdo real do playbook Ansible é do lado
  // Compose/AWX — aqui só se confere que o catálogo TEM o que ancorar.
  const hashMatches = Boolean(playbook.content_hash && playbook.content_hash.length > 0);
  const inventoryLabOnly = await hasActiveLabInventoryBinding(tx, escopo);
  // Playbook lab exige vínculo de inventário lab; produção (lab_only=false) não.
  const inventarioOk = playbook.lab_only ? inventoryLabOnly : true;

  const catalogoHomologado =
    playbook.active && playbook.homologation_status === "homologado";

  let result: AlignmentResult;
  if (motorIndisponivel) {
    result = "motor_indisponivel";
  } else if (!catalogoHomologado) {
    result = "awx_drift";
  } else if (templateFound && hashMatches && inventarioOk) {
    result = "alinhado";
  } else {
    result = "awx_drift";
  }

  const checkedAt = new Date();
  await tx`
    insert into automation_playbook_alignment
      (org_id, environment_id, playbook_id, instance_id,
       template_found, hash_matches, inventory_lab_only, result, checked_at, checked_by)
    values
      (${escopo.orgId}, ${escopo.environmentId}, ${playbook.id}, ${instanceId},
       ${templateFound}, ${hashMatches}, ${inventoryLabOnly}, ${result}, ${checkedAt},
       ${actorId ?? "system"})`;

  const trilha = auditoriaDoAlinhamento(result);
  await recordAudit(tx, escopo, {
    action: trilha.action,
    outcome: trilha.outcome,
    actorId,
    targetType: "automation_playbook",
    targetId: playbook.id,
    params: {
      playbook_id: playbook.id,
      instance_id: instanceId,
      result,
      template_found: templateFound,
      hash_matches: hashMatches,
      inventory_lab_only: inventoryLabOnly,
      content_hash: playbook.content_hash,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return {
    playbook_id: playbook.id,
    result,
    template_found: templateFound,
    hash_matches: hashMatches,
    inventory_lab_only: inventoryLabOnly,
    content_hash: playbook.content_hash,
    checked_at: checkedAt,
  };
}
