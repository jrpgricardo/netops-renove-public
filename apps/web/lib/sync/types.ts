import type postgres from "postgres";

export type DispositivoRemoto = {
  id: string;
  name: string;
  serial: string | null;
  primaryIp: string | null;
  site: string | null;
  manufacturer: string | null;
  model: string | null;
  status: string | null;
  /** Tags sanitizadas do Nautobot (até 32). */
  tags: string[];
};

export type ResumoSync = {
  syncRunId: string;
  imported: number;
  linked: number;
  conflicts: number;
  candidates: number;
  status: "succeeded" | "failed";
  errorSummary: string | null;
};

export type CandidatoReconciliacao = {
  id: string;
  localDeviceId: string;
  localDeviceName: string;
  nautobotExternalId: string;
  nautobotName: string;
  nautobotSite: string;
  nautobotAddress: string;
  matchKind: "ip_site";
  status: "pending" | "confirmed" | "rejected";
  createdAt: Date;
};

export type ConflitoSync = {
  id: string;
  deviceId: string;
  deviceName: string;
  fieldName: string;
  localValue: string | null;
  canonicalValue: string | null;
  detectedAt: Date;
};

export type ExecucaoSync = {
  id: string;
  connectorId: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  importedCount: number;
  linkedCount: number;
  conflictCount: number;
  candidateCount: number;
  errorSummary: string | null;
};

export type ListagemExecucoesSync = {
  items: ExecucaoSync[];
  total: number;
  limit: number;
  offset: number;
};

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 100;

function mapearExecucao(l: {
  id: string;
  connector_id: string;
  status: string;
  started_at: Date;
  finished_at: Date | null;
  imported_count: number;
  linked_count: number;
  conflict_count: number;
  candidate_count: number;
  error_summary: string | null;
}): ExecucaoSync {
  return {
    id: l.id,
    connectorId: l.connector_id,
    status: l.status,
    startedAt: l.started_at,
    finishedAt: l.finished_at,
    importedCount: l.imported_count,
    linkedCount: l.linked_count,
    conflictCount: l.conflict_count,
    candidateCount: l.candidate_count,
    errorSummary: l.error_summary,
  };
}

export async function listarExecucoesSync(
  tx: postgres.TransactionSql,
  opcoes: { limite?: number; offset?: number; connectorId?: string } = {},
): Promise<ListagemExecucoesSync> {
  const limite = Math.min(Math.max(opcoes.limite ?? LIMITE_PADRAO, 1), LIMITE_MAXIMO);
  const offset = Math.max(opcoes.offset ?? 0, 0);

  if (opcoes.connectorId) {
    const [totalRow] = await tx<{ n: number }[]>`
      select count(*)::int as n from sync_run where connector_id = ${opcoes.connectorId}`;
    const linhas = await tx<{
      id: string;
      connector_id: string;
      status: string;
      started_at: Date;
      finished_at: Date | null;
      imported_count: number;
      linked_count: number;
      conflict_count: number;
      candidate_count: number;
      error_summary: string | null;
    }[]>`
      select * from sync_run
       where connector_id = ${opcoes.connectorId}
       order by started_at desc
       limit ${limite} offset ${offset}`;
    return {
      items: linhas.map(mapearExecucao),
      total: totalRow?.n ?? 0,
      limit: limite,
      offset,
    };
  }

  const [totalRow] = await tx<{ n: number }[]>`
    select count(*)::int as n from sync_run`;
  const linhas = await tx<{
    id: string;
    connector_id: string;
    status: string;
    started_at: Date;
    finished_at: Date | null;
    imported_count: number;
    linked_count: number;
    conflict_count: number;
    candidate_count: number;
    error_summary: string | null;
  }[]>`
    select * from sync_run order by started_at desc limit ${limite} offset ${offset}`;
  return {
    items: linhas.map(mapearExecucao),
    total: totalRow?.n ?? 0,
    limit: limite,
    offset,
  };
}

export async function listarCandidatos(
  tx: postgres.TransactionSql,
  status: "pending" | "confirmed" | "rejected" = "pending",
): Promise<CandidatoReconciliacao[]> {
  const linhas = await tx<{
    id: string;
    local_device_id: string;
    nautobot_external_id: string;
    match_kind: string;
    status: string;
    nautobot_name: string;
    nautobot_site: string;
    nautobot_address: string;
    created_at: Date;
    device_name: string;
  }[]>`
    select c.*, d.name as device_name
      from reconciliation_candidate c
      join device d on d.id = c.local_device_id
     where c.status = ${status}
     order by c.created_at desc`;
  return linhas.map((l) => ({
    id: l.id,
    localDeviceId: l.local_device_id,
    localDeviceName: l.device_name,
    nautobotExternalId: l.nautobot_external_id,
    nautobotName: l.nautobot_name,
    nautobotSite: l.nautobot_site,
    nautobotAddress: l.nautobot_address,
    matchKind: "ip_site",
    status: l.status as CandidatoReconciliacao["status"],
    createdAt: l.created_at,
  }));
}

export async function listarConflitos(
  tx: postgres.TransactionSql,
  syncRunId?: string,
): Promise<ConflitoSync[]> {
  const linhas = syncRunId
    ? await tx<{
        id: string;
        device_id: string;
        field_name: string;
        local_value: string | null;
        canonical_value: string | null;
        detected_at: Date;
        device_name: string;
      }[]>`
        select sc.*, d.name as device_name
          from sync_conflict sc
          join device d on d.id = sc.device_id
         where sc.sync_run_id = ${syncRunId}
         order by sc.detected_at desc`
    : await tx<{
        id: string;
        device_id: string;
        field_name: string;
        local_value: string | null;
        canonical_value: string | null;
        detected_at: Date;
        device_name: string;
      }[]>`
        select sc.*, d.name as device_name
          from sync_conflict sc
          join device d on d.id = sc.device_id
         order by sc.detected_at desc
         limit 50`;
  return linhas.map((l) => ({
    id: l.id,
    deviceId: l.device_id,
    deviceName: l.device_name,
    fieldName: l.field_name,
    localValue: l.local_value,
    canonicalValue: l.canonical_value,
    detectedAt: l.detected_at,
  }));
}
