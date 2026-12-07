import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const GRUPO = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

export type VinculoOxidized = {
  deviceId: string;
  connectorId: string;
  nodeName: string;
  nodeGroup: string | null;
};

export class VinculoInvalidoError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "VinculoInvalidoError";
  }
}

export function validarIdentidadeNo(nodeName: string, nodeGroup: string | null): void {
  if (!NOME.test(nodeName) || nodeName.includes("..")) {
    throw new VinculoInvalidoError("nome_invalido");
  }
  if (nodeGroup === null || nodeGroup === "") return;
  if (!GRUPO.test(nodeGroup) || nodeGroup.includes("..") || nodeGroup.startsWith("/")) {
    throw new VinculoInvalidoError("grupo_invalido");
  }
}

export async function buscarVinculo(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<VinculoOxidized | null> {
  if (!UUID.test(deviceId)) return null;
  const [linha] = await tx<{
    device_id: string;
    connector_id: string;
    node_name: string;
    node_group: string | null;
  }[]>`
    select device_id, connector_id, node_name, node_group
      from device_oxidized_node
     where device_id = ${deviceId}`;
  if (!linha) return null;
  return {
    deviceId: linha.device_id,
    connectorId: linha.connector_id,
    nodeName: linha.node_name,
    nodeGroup: linha.node_group,
  };
}

export async function salvarVinculo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  connectorId: string,
  nodeName: string,
  nodeGroup: string | null,
): Promise<VinculoOxidized> {
  if (!UUID.test(deviceId) || !UUID.test(connectorId)) {
    throw new VinculoInvalidoError("identificador_invalido");
  }
  validarIdentidadeNo(nodeName, nodeGroup);
  const grupo = nodeGroup && nodeGroup.length > 0 ? nodeGroup : null;

  const [dispositivo] = await tx<{ id: string }[]>`
    select id from device where id = ${deviceId} and archived_at is null`;
  if (!dispositivo) throw new VinculoInvalidoError("dispositivo_inexistente");

  const [conector] = await tx<{ id: string }[]>`
    select id from connector
     where id = ${connectorId} and kind = 'oxidized' and status = 'ativo'`;
  if (!conector) throw new VinculoInvalidoError("conector_inexistente");

  const [linha] = await tx<{
    device_id: string;
    connector_id: string;
    node_name: string;
    node_group: string | null;
  }[]>`
    insert into device_oxidized_node (
      org_id, environment_id, device_id, connector_id, node_name, node_group
    ) values (
      ${escopo.orgId}, ${escopo.environmentId}, ${deviceId}, ${connectorId}, ${nodeName}, ${grupo}
    )
    on conflict (device_id) do update set
      connector_id = excluded.connector_id,
      node_name = excluded.node_name,
      node_group = excluded.node_group,
      updated_at = now()
    returning device_id, connector_id, node_name, node_group`;

  await recordAudit(tx, escopo, {
    action: "device.oxidized_node",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      connector_id: connectorId,
      node_name: nodeName,
      node_group: grupo,
    },
    correlationId,
  });

  return {
    deviceId: linha!.device_id,
    connectorId: linha!.connector_id,
    nodeName: linha!.node_name,
    nodeGroup: linha!.node_group,
  };
}

export async function removerVinculo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
): Promise<boolean> {
  if (!UUID.test(deviceId)) return false;
  const apagados = await tx<{ device_id: string }[]>`
    delete from device_oxidized_node where device_id = ${deviceId} returning device_id`;
  if (apagados.length === 0) return false;
  await recordAudit(tx, escopo, {
    action: "device.oxidized_node",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: { device_id: deviceId, connector_id: null, node_name: null, node_group: null },
    correlationId,
  });
  return true;
}
