import type postgres from "postgres";
import { DomainError } from "../api/session.js";

/**
 * Listagem do catálogo de playbooks (D-7-08) — leitura para seletor da UI.
 * Sem segredos; RLS via set_config do request context.
 */

export type CatalogPlaybookListItem = {
  id: string;
  slug: string;
  /** `automation_playbook.version` é `integer` (0038) — nunca string. */
  version: number;
  command_class: string;
  platforms: string[];
  homologation_status: string;
  lab_only: boolean;
  active: boolean;
  estimated_risk: string;
  rollback_declared: boolean;
};

export type ListPlaybooksFilters = {
  homologation_status?: string;
  lab_only?: boolean;
  command_class?: string;
  /** Filtra playbooks cujo array platforms contém esta plataforma. */
  platform?: string;
  active?: boolean;
};

export async function listPlaybooks(
  tx: postgres.TransactionSql,
  filters: ListPlaybooksFilters = {},
): Promise<{ items: CatalogPlaybookListItem[] }> {
  const homologation = filters.homologation_status ?? null;
  const labOnly = filters.lab_only ?? null;
  const commandClass = filters.command_class ?? null;
  const platform = filters.platform ?? null;
  const active = filters.active ?? null;

  const items = await tx<CatalogPlaybookListItem[]>`
    select id, slug, version, command_class, platforms, homologation_status,
           lab_only, active, risk as estimated_risk, rollback_declared
      from automation_playbook
     where (${homologation}::text is null or homologation_status = ${homologation})
       and (${labOnly}::boolean is null or lab_only = ${labOnly})
       and (${commandClass}::text is null or command_class = ${commandClass})
       and (${platform}::text is null or ${platform} = any (platforms))
       and (${active}::boolean is null or active = ${active})
     order by slug asc
     limit 200`;

  return { items };
}

export type CatalogPlaybook = {
  id: string;
  slug: string;
  name: string;
  purpose: string;
  playbook_type: string;
  platforms: string[];
  risk: string;
  parameter_schema: unknown;
  rollback_declared: boolean;
  rollback_conditions: string | null;
  active: boolean;
  version: number;
};

/** Leitura de um playbook do par ativo. RLS vazia vira ausência, não vazamento. */
export async function getPlaybook(
  tx: postgres.TransactionSql,
  id: string,
): Promise<CatalogPlaybook> {
  const [row] = await tx<CatalogPlaybook[]>`
    select id, slug, name, purpose, playbook_type, platforms, risk,
           parameter_schema, rollback_declared, rollback_conditions, active, version
      from automation_playbook
     where id = ${id}::uuid
     limit 1`;
  if (!row) throw new DomainError(404, "playbook_nao_catalogado");
  return row;
}

export function parseListPlaybooksQuery(url: URL): ListPlaybooksFilters {
  const filters: ListPlaybooksFilters = {};
  const hs = url.searchParams.get("homologation_status");
  if (hs) {
    if (!["rascunho", "homologado", "revogado"].includes(hs)) {
      throw new DomainError(400, "requisicao_malformada");
    }
    filters.homologation_status = hs;
  }
  const lab = url.searchParams.get("lab_only");
  if (lab === "true") filters.lab_only = true;
  else if (lab === "false") filters.lab_only = false;
  else if (lab !== null) throw new DomainError(400, "requisicao_malformada");

  const cc = url.searchParams.get("command_class");
  if (cc) filters.command_class = cc;

  const platform = url.searchParams.get("platform");
  if (platform) filters.platform = platform;

  const active = url.searchParams.get("active");
  if (active === "true") filters.active = true;
  else if (active === "false") filters.active = false;
  else if (active !== null) throw new DomainError(400, "requisicao_malformada");

  return filters;
}
