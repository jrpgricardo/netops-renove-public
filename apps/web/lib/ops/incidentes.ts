import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";

export type SeveridadeIncidente = "baixa" | "media" | "alta" | "critica";
export type EstadoIncidente = "aberto" | "atribuido" | "encerrado";

export type Incidente = {
  id: string;
  title: string;
  severity: SeveridadeIncidente;
  state: EstadoIncidente;
  deviceId: string | null;
  assigneeUserId: string | null;
  causeProbable: string | null;
  actionTaken: string | null;
  ticketRef: string | null;
  evidence: unknown;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
};

export type NotaIncidente = {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
};

type Linha = {
  id: string;
  title: string;
  severity: SeveridadeIncidente;
  state: EstadoIncidente;
  device_id: string | null;
  assignee_user_id: string | null;
  cause_probable: string | null;
  action_taken: string | null;
  ticket_ref: string | null;
  evidence: unknown;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  closed_at: Date | null;
};

function mapear(linha: Linha): Incidente {
  return {
    id: linha.id,
    title: linha.title,
    severity: linha.severity,
    state: linha.state,
    deviceId: linha.device_id,
    assigneeUserId: linha.assignee_user_id,
    causeProbable: linha.cause_probable,
    actionTaken: linha.action_taken,
    ticketRef: linha.ticket_ref,
    evidence: linha.evidence,
    createdBy: linha.created_by,
    createdAt: linha.created_at.toISOString(),
    updatedAt: linha.updated_at.toISOString(),
    closedAt: linha.closed_at?.toISOString() ?? null,
  };
}

export async function listarIncidentes(
  tx: postgres.TransactionSql,
  limite = 50,
): Promise<Incidente[]> {
  const linhas = await tx<Linha[]>`
    select * from ops_incident
     order by updated_at desc
     limit ${Math.min(Math.max(limite, 1), 100)}`;
  return linhas.map(mapear);
}

export async function buscarIncidente(
  tx: postgres.TransactionSql,
  id: string,
): Promise<Incidente | null> {
  const [linha] = await tx<Linha[]>`select * from ops_incident where id = ${id}`;
  return linha ? mapear(linha) : null;
}

export async function listarNotas(
  tx: postgres.TransactionSql,
  incidentId: string,
): Promise<NotaIncidente[]> {
  const linhas = await tx<{ id: string; author_id: string; body: string; created_at: Date }[]>`
    select id, author_id, body, created_at
      from ops_incident_note
     where incident_id = ${incidentId}
     order by created_at`;
  return linhas.map((l) => ({
    id: l.id,
    authorId: l.author_id,
    body: l.body,
    createdAt: l.created_at.toISOString(),
  }));
}

export async function criarIncidente(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: {
    title: string;
    severity: SeveridadeIncidente;
    deviceId?: string | null;
    ticketRef?: string | null;
    evidence?: unknown;
  },
): Promise<Incidente> {
  const [linha] = await tx<Linha[]>`
    insert into ops_incident (
      org_id, environment_id, title, severity, state, device_id,
      ticket_ref, evidence, created_by
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${entrada.title}, ${entrada.severity},
      'aberto', ${entrada.deviceId ?? null}, ${entrada.ticketRef ?? null},
      ${tx.json((entrada.evidence ?? []) as postgres.JSONValue)}, ${atorId}
    )
    returning *`;
  await recordAudit(tx, escopo, {
    action: "incident.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "incident",
    targetId: linha!.id,
    params: {
      incident_id: linha!.id,
      severity: entrada.severity,
      device_id: entrada.deviceId ?? null,
      ticket_ref: entrada.ticketRef ?? null,
    },
    correlationId,
  });
  return mapear(linha!);
}

/** Referência sanitizada — sem dump, IP de bancada, segredo ou config bruta. */
export type EvidenciaIncidente = {
  kind: "oxidized_diff" | "napalm_coleta" | "batfish_validation" | "ops_event" | "outro";
  label: string;
  refId?: string;
  observedAt?: string;
  attachedAt: string;
};

function normalizarEvidencias(raw: unknown): EvidenciaIncidente[] {
  if (!Array.isArray(raw)) return [];
  const out: EvidenciaIncidente[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const kind = o.kind;
    if (
      kind !== "oxidized_diff" &&
      kind !== "napalm_coleta" &&
      kind !== "batfish_validation" &&
      kind !== "ops_event" &&
      kind !== "outro"
    ) {
      continue;
    }
    if (typeof o.label !== "string" || !o.label.trim()) continue;
    out.push({
      kind,
      label: o.label.trim().slice(0, 200),
      ...(typeof o.refId === "string" ? { refId: o.refId.slice(0, 64) } : {}),
      ...(typeof o.observedAt === "string" ? { observedAt: o.observedAt.slice(0, 40) } : {}),
      attachedAt:
        typeof o.attachedAt === "string" ? o.attachedAt.slice(0, 40) : new Date().toISOString(),
    });
    if (out.length >= 40) break;
  }
  return out;
}

/**
 * Anexa referência de evidência ao incidente (PRD §3 / §7).
 * Só metadados — nunca valor de config, fingerprint completo ou segredo.
 */
export async function anexarEvidenciaIncidente(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  entrada: {
    kind: EvidenciaIncidente["kind"];
    label: string;
    refId?: string;
    observedAt?: string;
  },
): Promise<Incidente | null> {
  const atual = await buscarIncidente(tx, id);
  if (!atual || atual.state === "encerrado") return null;
  const lista = normalizarEvidencias(atual.evidence);
  const nova: EvidenciaIncidente = {
    kind: entrada.kind,
    label: entrada.label.trim().slice(0, 200),
    ...(entrada.refId ? { refId: entrada.refId.slice(0, 64) } : {}),
    ...(entrada.observedAt ? { observedAt: entrada.observedAt.slice(0, 40) } : {}),
    attachedAt: new Date().toISOString(),
  };
  if (!nova.label) return null;
  const proxima = [...lista, nova].slice(-40);
  const [linha] = await tx<Linha[]>`
    update ops_incident set
      evidence = ${tx.json(proxima)},
      updated_at = now()
     where id = ${id}
    returning *`;
  if (!linha) return null;
  await recordAudit(tx, escopo, {
    action: "incident.update",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "incident",
    targetId: id,
    params: {
      incident_id: id,
      severity: atual.severity,
      state: atual.state,
      evidence_kind: nova.kind,
      evidence_count: proxima.length,
    },
    correlationId,
  });
  return mapear(linha);
}

export async function atualizarIncidente(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  entrada: {
    severity?: SeveridadeIncidente;
    assigneeUserId?: string | null;
    ticketRef?: string | null;
    state?: "aberto" | "atribuido";
  },
): Promise<Incidente | null> {
  const atual = await buscarIncidente(tx, id);
  if (!atual || atual.state === "encerrado") return null;
  const severity = entrada.severity ?? atual.severity;
  const assignee = entrada.assigneeUserId !== undefined ? entrada.assigneeUserId : atual.assigneeUserId;
  const ticket = entrada.ticketRef !== undefined ? entrada.ticketRef : atual.ticketRef;
  const state = entrada.state ?? (assignee ? "atribuido" : atual.state === "atribuido" ? "atribuido" : "aberto");
  const [linha] = await tx<Linha[]>`
    update ops_incident set
      severity = ${severity},
      assignee_user_id = ${assignee},
      ticket_ref = ${ticket},
      state = ${state},
      updated_at = now()
     where id = ${id}
    returning *`;
  if (!linha) return null;
  await recordAudit(tx, escopo, {
    action: "incident.update",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "incident",
    targetId: id,
    params: {
      incident_id: id,
      severity,
      state,
      assignee_user_id: assignee,
      ticket_ref: ticket,
    },
    correlationId,
  });
  return mapear(linha);
}

export async function comentarIncidente(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  body: string,
): Promise<NotaIncidente | null> {
  const atual = await buscarIncidente(tx, id);
  if (!atual || atual.state === "encerrado") return null;
  const [nota] = await tx<{ id: string; author_id: string; body: string; created_at: Date }[]>`
    insert into ops_incident_note (
      org_id, environment_id, incident_id, author_id, body
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${id}, ${atorId}, ${body}
    )
    returning id, author_id, body, created_at`;
  await tx`update ops_incident set updated_at = now() where id = ${id}`;
  await recordAudit(tx, escopo, {
    action: "incident.update",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "incident",
    targetId: id,
    params: { incident_id: id, severity: atual.severity, state: atual.state },
    correlationId,
  });
  return {
    id: nota!.id,
    authorId: nota!.author_id,
    body: nota!.body,
    createdAt: nota!.created_at.toISOString(),
  };
}

export async function encerrarIncidente(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
  entrada: { causeProbable: string; actionTaken: string },
): Promise<Incidente | null> {
  const atual = await buscarIncidente(tx, id);
  if (!atual || atual.state === "encerrado") return null;
  const [linha] = await tx<Linha[]>`
    update ops_incident set
      state = 'encerrado',
      cause_probable = ${entrada.causeProbable},
      action_taken = ${entrada.actionTaken},
      closed_at = now(),
      updated_at = now()
     where id = ${id}
    returning *`;
  if (!linha) return null;
  await recordAudit(tx, escopo, {
    action: "incident.close",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "incident",
    targetId: id,
    params: { incident_id: id, severity: atual.severity, state: "encerrado" },
    correlationId,
  });
  return mapear(linha);
}
