import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";

export type KindEvento = "manual" | "falha_coleta" | "analise" | "mudanca";
export type SeveridadeEvento = "info" | "aviso" | "alta";

export type EventoOperacional = {
  id: string;
  kind: KindEvento;
  deviceId: string | null;
  site: string | null;
  severity: SeveridadeEvento;
  summary: string;
  source: string;
  sourceRef: string | null;
  incidentId: string | null;
  occurredAt: string;
  createdBy: string;
};

type Linha = {
  id: string;
  kind: KindEvento;
  device_id: string | null;
  site: string | null;
  severity: SeveridadeEvento;
  summary: string;
  source: string;
  source_ref: string | null;
  incident_id: string | null;
  occurred_at: Date;
  created_by: string;
};

function mapear(linha: Linha): EventoOperacional {
  return {
    id: linha.id,
    kind: linha.kind,
    deviceId: linha.device_id,
    site: linha.site,
    severity: linha.severity,
    summary: linha.summary,
    source: linha.source,
    sourceRef: linha.source_ref,
    incidentId: linha.incident_id,
    occurredAt: linha.occurred_at.toISOString(),
    createdBy: linha.created_by,
  };
}

export async function criarEvento(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: {
    kind: KindEvento;
    summary: string;
    source: string;
    severity?: SeveridadeEvento;
    deviceId?: string | null;
    site?: string | null;
    sourceRef?: string | null;
    incidentId?: string | null;
    occurredAt?: string | null;
  },
): Promise<EventoOperacional> {
  const [linha] = await tx<Linha[]>`
    insert into ops_event (
      org_id, environment_id, kind, device_id, site, severity, summary,
      source, source_ref, incident_id, occurred_at, created_by
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${entrada.kind},
      ${entrada.deviceId ?? null}, ${entrada.site ?? null},
      ${entrada.severity ?? "info"}, ${entrada.summary.slice(0, 500)},
      ${entrada.source.slice(0, 64)}, ${entrada.sourceRef ?? null},
      ${entrada.incidentId ?? null},
      ${entrada.occurredAt ? new Date(entrada.occurredAt) : new Date()},
      ${atorId}
    )
    returning *`;
  await recordAudit(tx, escopo, {
    action: "ops_event.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "ops_event",
    targetId: linha!.id,
    params: {
      event_id: linha!.id,
      kind: entrada.kind,
      device_id: entrada.deviceId ?? null,
      incident_id: entrada.incidentId ?? null,
      severity: entrada.severity ?? "info",
    },
    correlationId,
  });
  return mapear(linha!);
}

/** Linha do tempo do painel — últimos eventos do escopo (RLS). */
export async function listarEventosRecentes(
  tx: postgres.TransactionSql,
  limite = 8,
): Promise<EventoOperacional[]> {
  const linhas = await tx<Linha[]>`
    select * from ops_event
     order by occurred_at desc
     limit ${Math.min(Math.max(limite, 1), 30)}`;
  return linhas.map(mapear);
}

export async function correlacionarComIncidente(
  tx: postgres.TransactionSql,
  incidentId: string,
  deviceId: string | null,
  ancoraIso: string,
  janelaMinutos = 120,
): Promise<EventoOperacional[]> {
  if (!deviceId) return [];
  const ancora = new Date(ancoraIso);
  const inicio = new Date(ancora.getTime() - janelaMinutos * 60_000);
  const fim = new Date(ancora.getTime() + janelaMinutos * 60_000);
  const linhas = await tx<Linha[]>`
    select * from ops_event
     where device_id = ${deviceId}
       and occurred_at >= ${inicio}
       and occurred_at <= ${fim}
     order by occurred_at desc
     limit 50`;
  // Também sugere falhas NAPALM locais ainda não materializadas como evento.
  const falhas = await tx<{ fonte: string; outcome: string; collected_at: Date }[]>`
    (
      select 'get_facts'::text as fonte, outcome::text, collected_at
        from device_napalm_facts
       where device_id = ${deviceId} and outcome = 'falha'
         and collected_at >= ${inicio} and collected_at <= ${fim}
      union all
      select source, outcome::text, collected_at
        from device_napalm_interfaces
       where device_id = ${deviceId} and outcome = 'falha'
         and collected_at >= ${inicio} and collected_at <= ${fim}
    )
    order by collected_at desc
    limit 20`;
  const sugeridos: EventoOperacional[] = falhas.map((f, i) => ({
    id: `sugerido-${i}-${f.collected_at.toISOString()}`,
    kind: "falha_coleta",
    deviceId,
    site: null,
    severity: "alta",
    summary: `Falha local ${f.fonte} (ainda sem evento gravado).`,
    source: f.fonte,
    sourceRef: null,
    incidentId,
    occurredAt: f.collected_at.toISOString(),
    createdBy: "sistema",
  }));
  return [...linhas.map(mapear), ...sugeridos].sort((a, b) =>
    a.occurredAt < b.occurredAt ? 1 : -1,
  );
}

export type FrescorDispositivo = {
  ultimaColetaNapalm: string | null;
  vinculoOxidizedEm: string | null;
  validationState: string | null;
};

export async function lerFrescorDispositivo(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<FrescorDispositivo> {
  const [napalm] = await tx<{ collected_at: Date }[]>`
    select collected_at from (
      select collected_at from device_napalm_facts where device_id = ${deviceId}
      union all
      select collected_at from device_napalm_interfaces where device_id = ${deviceId}
      union all
      select collected_at from device_napalm_routes where device_id = ${deviceId}
      union all
      select collected_at from device_napalm_neighbors where device_id = ${deviceId}
    ) t
    order by collected_at desc
    limit 1`;
  const [ox] = await tx<{ updated_at: Date }[]>`
    select updated_at from device_oxidized_node where device_id = ${deviceId} limit 1`;
  const [dev] = await tx<{ validation_state: string }[]>`
    select validation_state from device where id = ${deviceId}`;
  return {
    ultimaColetaNapalm: napalm?.collected_at.toISOString() ?? null,
    vinculoOxidizedEm: ox?.updated_at.toISOString() ?? null,
    validationState: dev?.validation_state ?? null,
  };
}
