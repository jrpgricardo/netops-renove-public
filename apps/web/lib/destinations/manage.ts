import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { avaliarDestino, type EntradaDestino, type ResultadoAvaliacao } from "./evaluate.js";

export type DestinoAutorizado = {
  id: string;
  kind: "host" | "prefix" | "domain";
  value: string;
  priority: number;
};

function mapear(l: Record<string, unknown>): DestinoAutorizado {
  return {
    id: String(l.id),
    kind: l.kind as DestinoAutorizado["kind"],
    value: String(l.value),
    priority: Number(l.priority),
  };
}

export async function listarDestinos(tx: postgres.TransactionSql): Promise<DestinoAutorizado[]> {
  const linhas = await tx<Record<string, unknown>[]>`
    select id, kind, value, priority from authorized_destination
     order by priority desc, kind, value`;
  return linhas.map(mapear);
}

export async function registrarDestino(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  entrada: { kind: DestinoAutorizado["kind"]; value: string; priority?: number },
): Promise<DestinoAutorizado> {
  const anteriores = await listarDestinos(tx);
  const [linha] = await tx<Record<string, unknown>[]>`
    insert into authorized_destination
      (org_id, environment_id, kind, value, priority, created_by)
    values (${escopo.orgId}, ${escopo.environmentId}, ${entrada.kind}, ${entrada.value},
            ${entrada.priority ?? 0}, ${atorId})
    returning id, kind, value, priority`;
  const novo = mapear(linha!);
  await recordAudit(tx, escopo, {
    action: "destination.create",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "authorized_destination",
    targetId: novo.id,
    params: { kind: novo.kind, value: novo.value, entries_before: anteriores.length },
    correlationId,
  });
  return novo;
}

export async function removerDestino(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  id: string,
): Promise<boolean> {
  const [linha] = await tx<{ id: string; kind: string; value: string }[]>`
    delete from authorized_destination where id = ${id} returning id, kind, value`;
  if (!linha) return false;
  await recordAudit(tx, escopo, {
    action: "destination.delete",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "authorized_destination",
    targetId: linha.id,
    params: { kind: linha.kind, value: linha.value },
    correlationId,
  });
  return true;
}

export async function avaliarNoEscopo(
  tx: postgres.TransactionSql,
  host: string,
  opcoes: { resolvedAddresses?: string[]; resolutionFailed?: boolean } = {},
): Promise<ResultadoAvaliacao> {
  const entradas: EntradaDestino[] = (await listarDestinos(tx)).map((d) => ({
    id: d.id,
    kind: d.kind,
    value: d.value,
    priority: d.priority,
  }));
  return avaliarDestino(entradas, host, opcoes);
}
