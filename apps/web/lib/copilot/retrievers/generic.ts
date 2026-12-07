import type postgres from "postgres";
import { decide, type Principal } from "@/lib/rbac/engine.js";
import { classifyFreshness } from "../data-freshness.js";
import { redactContextRecord, redactRawExcerpt } from "../redact-context.js";
import { DOMAIN_LABELS, SOURCE_CATALOG } from "../registry.js";
import type { Fact, SourceRef, UnavailableItem } from "../envelope.js";
import type { CopilotDomain, RetrieverParams, RetrieverResult } from "../types.js";

/**
 * T617/FR-007–FR-009 · Retriever genérico — UM caminho de consulta para todos
 * os domínios, e não um por domínio.
 *
 * A generalização é deliberada (e não preguiça): cada view `copilot_v_*`
 * (0029) expõe um `observed_at` uniforme, então o mesmo código ordena,
 * calcula frescor e monta `Fact`/`SourceRef` para qualquer domínio sem
 * conhecer o nome de coluna de origem. O que MUDA por domínio — o filtro
 * (`buildWhere`) e a frase do fato (`describeFact`) — fica isolado em duas
 * funções pequenas, fáceis de auditar lado a lado.
 *
 * ORDEM DAS GUARDAS, e por quê (ADR-0023):
 *   1. RBAC do domínio — `decide()`, sem tocar a view. Negado nunca chega a
 *      montar SQL nenhum.
 *   2. Consulta na view allowlisted (nunca em tabela base).
 *   3. Redação por registro (`redactContextRecord`) — falha fechada se a view
 *      expôs algo que não devia.
 *   4. Classificação de frescor por registro — dado com mais de 7 dias vira
 *      `unavailable[stale_data]` ALÉM de continuar como fato histórico
 *      rotulado (FR-016).
 */

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;

function buildWhere(
  domain: CopilotDomain,
  params: RetrieverParams,
): { where: string; values: (string | number)[] } {
  const values: (string | number)[] = [];
  const clauses: string[] = [];

  const addValue = (value: string | number): number => {
    values.push(value);
    return values.length;
  };

  switch (domain) {
    case "device":
      if (params.deviceId) {
        clauses.push(`id = $${addValue(params.deviceId)}::uuid`);
      } else if (params.hostOrIp) {
        const i = addValue(`%${params.hostOrIp}%`);
        clauses.push(`(management_address ilike $${i} or name ilike $${i})`);
      }
      break;
    case "validation":
    case "validation_raw":
    case "discovery":
      if (params.deviceId) clauses.push(`device_id = $${addValue(params.deviceId)}::uuid`);
      break;
    case "connector":
      if (params.connectorId) {
        clauses.push(`id = $${addValue(params.connectorId)}::uuid`);
      } else if (params.hostOrIp) {
        clauses.push(`host ilike $${addValue(`%${params.hostOrIp}%`)}`);
      }
      break;
    case "sync":
      if (params.syncRunId) {
        clauses.push(`id = $${addValue(params.syncRunId)}::uuid`);
      } else if (params.connectorId) {
        clauses.push(`connector_id = $${addValue(params.connectorId)}::uuid`);
      }
      break;
    case "candidate":
      if (params.deviceId) {
        clauses.push(`local_device_id = $${addValue(params.deviceId)}::uuid`);
      } else {
        // Sem entidade, a pergunta padrão é "o que está pendente" — a fila
        // que US3 descreve, não o histórico já resolvido.
        clauses.push(`status = 'pending'`);
      }
      break;
    case "alert":
      if (params.connectorId) clauses.push(`subject_id = $${addValue(params.connectorId)}::uuid`);
      break;
    case "audit_summary":
      if (params.correlationId) {
        clauses.push(`correlation_id = $${addValue(params.correlationId)}`);
      } else if (params.deviceId) {
        clauses.push(`target_id = $${addValue(params.deviceId)}`);
      }
      break;
    case "config_diff":
      // Views 0076 expõem ids como text — não castar para uuid.
      if (params.deviceId) {
        clauses.push(`device_id = $${addValue(params.deviceId)}`);
      } else if (params.hostOrIp) {
        const i = addValue(`%${params.hostOrIp}%`);
        clauses.push(`(device_name ilike $${i} or site ilike $${i} or oxidized_node ilike $${i})`);
      }
      break;
    case "automation_job":
      // UUID da pergunta pode ser execution_id ou plan_id (sem entidade dedicada).
      if (params.deviceId) {
        const i = addValue(params.deviceId);
        clauses.push(`(id = $${i} or plan_id = $${i})`);
      }
      break;
    case "incident":
      if (params.deviceId) clauses.push(`id = $${addValue(params.deviceId)}`);
      break;
    case "docs":
      // Catálogo estático de runbooks — sem filtro por entidade.
      break;
  }

  return { where: clauses.join(" and "), values };
}

/** Interpolação segura de valor de coluna desconhecido (evita `[object Object]`). */
function s(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

function describeFact(
  domain: CopilotDomain,
  row: Record<string, unknown>,
  freshness: "fresh" | "stale_warning" | "unavailable",
): string {
  const staleTag =
    freshness === "unavailable"
      ? " [histórico — observado há mais de 7 dias]"
      : freshness === "stale_warning"
        ? " [desatualizado — observado há mais de 24 h]"
        : "";

  switch (domain) {
    case "device":
      return (
        `Dispositivo ${s(row.name)} (${s(row.management_address)}) — origem ${s(row.origin)}, ` +
        `inventário ${s(row.inventory_state)}, validação ${s(row.validation_state)}` +
        (row.nautobot_external_id ? `, vinculado ao Nautobot (${s(row.nautobot_external_id)})` : "") +
        staleTag
      );
    case "validation":
      return (
        `Tentativa de validação ${s(row.id)} do dispositivo ${s(row.device_id)}: resultado ${s(row.outcome)}` +
        (row.category ? `, categoria ${s(row.category)}` : "") +
        staleTag
      );
    case "validation_raw":
      return (
        `Excerpt redigido da saída de validação do dispositivo ${s(row.device_id)}` +
        (row.category ? ` (categoria ${s(row.category)})` : "") +
        `: ${s(row.excerpt)}` +
        staleTag
      );
    case "discovery":
      return `Descoberta do dispositivo ${s(row.device_id)}: ${row.summary ? s(row.summary) : "sem detalhes adicionais"}` + staleTag;
    case "alert":
      return `Alerta "${s(row.title)}" — severidade ${s(row.severity)}, estado ${s(row.status)}` + staleTag;
    case "connector":
      return (
        `Conector ${s(row.kind)} (${s(row.host)}) — status ${s(row.status)}` +
        (row.last_state ? `, último estado ${s(row.last_state)}` : "") +
        staleTag
      );
    case "sync":
      return (
        `Sincronização ${s(row.id)} do conector ${s(row.connector_id)} — status ${s(row.status)}, ` +
        `resumo ${JSON.stringify(row.summary)}` +
        staleTag
      );
    case "candidate":
      return (
        `Candidato de reconciliação ${s(row.id)} — status ${s(row.status)}, dispositivo local ` +
        `${s(row.local_device_id)}, Nautobot ${s(row.nautobot_external_id)}` +
        staleTag
      );
    case "audit_summary":
      return `Evento de auditoria "${s(row.action)}" — desfecho ${s(row.outcome)}` + staleTag;
    case "config_diff":
      return (
        `Vínculo Oxidized do dispositivo ${s(row.device_name)}` +
        (row.oxidized_node ? ` (nó ${s(row.oxidized_node)})` : " (sem nó)") +
        " — metadado de inventário; diff textual exige leitura Oxidized dedicada" +
        (row.note ? `; ${s(row.note)}` : "") +
        staleTag
      );
    case "automation_job":
      return (
        `Job de automação ${s(row.id)} — status ${s(row.status)}` +
        (row.plan_id ? `, plano ${s(row.plan_id)}` : "") +
        (row.note ? `: ${s(row.note)}` : "") +
        staleTag
      );
    case "incident":
      return (
        `Incidente "${s(row.title)}" — severidade ${s(row.severity)}, estado ${s(row.status)}` +
        (row.note ? `: ${s(row.note)}` : "") +
        staleTag
      );
    case "docs":
      return `Documentação "${s(row.title)}" (${s(row.id)})` + (row.note ? `: ${s(row.note)}` : "") + staleTag;
  }
}

async function queryView(
  tx: postgres.TransactionSql,
  viewName: string,
  domain: CopilotDomain,
  params: RetrieverParams,
  limit: number,
): Promise<Record<string, unknown>[]> {
  const { where, values } = buildWhere(domain, params);
  const limitIndex = values.length + 1;
  // `viewName` vem SEMPRE do registry estático (`SOURCE_CATALOG`), nunca de
  // entrada do usuário — é seguro interpolar o identificador aqui. Os valores
  // de filtro, esses sim de origem externa, entram só como parâmetros ($1…).
  const query =
    `select * from ${viewName}` +
    (where ? ` where ${where}` : "") +
    ` order by observed_at desc nulls last limit $${limitIndex}`;
  return await tx.unsafe(query, [...values, limit]);
}

export async function resolveGenericRetriever(
  tx: postgres.TransactionSql,
  principal: Principal,
  params: RetrieverParams,
): Promise<RetrieverResult> {
  const { domain } = params;
  const entry = SOURCE_CATALOG[domain];
  const label = DOMAIN_LABELS[domain];

  // Guarda 1 (ADR-0023): RBAC do domínio, antes de qualquer SQL.
  const decision = decide(principal, entry.rbacAction);
  if (!decision.allowed) {
    return {
      domain,
      facts: [],
      sources: [],
      unavailable: [
        {
          domain,
          reason: "permission_denied",
          message: `sem permissão (${entry.rbacAction}) para consultar ${label} — este perfil não vê este domínio`,
        },
      ],
    };
  }

  const limit = Math.min(Math.max(params.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const rows = await queryView(tx, entry.viewName, domain, params, limit);

  if (rows.length === 0) {
    return {
      domain,
      facts: [],
      sources: [],
      unavailable: [
        {
          domain,
          reason: "not_found",
          message: `nenhum registro de ${label} encontrado no escopo ativo para esta pergunta`,
        },
      ],
    };
  }

  const now = new Date();
  const facts: Fact[] = [];
  const sources: SourceRef[] = [];
  const unavailable: UnavailableItem[] = [];

  for (const raw of rows) {
    // T641/FR-010: excerpt bruto é redigido ANTES de qualquer fato/LLM —
    // inclusive antes de `redactContextRecord` (chaves) e `describeFact`.
    const preparado =
      domain === "validation_raw" && typeof raw.excerpt === "string"
        ? { ...raw, excerpt: redactRawExcerpt(raw.excerpt) }
        : raw;

    // Guarda 3 (SR-010): falha fechada se a view expôs campo proibido.
    const sanitized = redactContextRecord(preparado);

    const observedAtRaw = sanitized.observed_at as Date | string | null;
    const observedAt = observedAtRaw ? new Date(observedAtRaw) : now;
    const freshness = classifyFreshness(observedAt, now);
    const id = s(sanitized.id);

    const source: SourceRef = {
      type: domain,
      id,
      correlationId: (sanitized.correlation_id as string | null | undefined) ?? null,
      timestamp: observedAt.toISOString(),
    };

    sources.push(source);
    facts.push({ text: describeFact(domain, sanitized, freshness), source, permission: entry.rbacAction });

    // FR-016: acima de 7 dias, o fato continua acima (histórico rotulado),
    // mas o domínio some para CONCLUSÃO operacional.
    if (freshness === "unavailable") {
      unavailable.push({
        domain,
        reason: "stale_data",
        message: `dado de ${label} (${id}) tem mais de 7 dias — indisponível para conclusão operacional; mantido como fato histórico`,
      });
    }
  }

  return { domain, facts, sources, unavailable };
}
