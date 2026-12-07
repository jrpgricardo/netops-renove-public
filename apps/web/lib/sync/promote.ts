import type postgres from "postgres";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import { mapearVendorPlataforma, portaPadrao } from "./catalog-map.js";

export class PromocaoError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "PromocaoError";
  }
}

/** Promoção explícita: Nautobot vence em campos estruturais (Inc 3A). */
export async function promoverDispositivo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  entrada: {
    nautobotExternalId: string;
    name: string;
    site: string;
    managementAddress: string;
    manufacturer: string | null;
    model: string | null;
    serial: string | null;
    confirm: true;
  },
): Promise<{ deviceId: string; inventoryState: string }> {
  if (!entrada.confirm) throw new PromocaoError("confirmacao_obrigatoria");

  const [local] = await tx<{ id: string; origin: string; inventory_state: string }[]>`
    select id, origin, inventory_state from device
     where id = ${deviceId} and archived_at is null`;
  if (!local) throw new PromocaoError("dispositivo_inexistente");
  if (local.origin !== "manual" && local.inventory_state !== "pending_reconciliation") {
    throw new PromocaoError("promocao_nao_aplicavel");
  }

  const mapeamento = mapearVendorPlataforma(entrada.manufacturer, entrada.model);

  const [atual] = await tx<{
    vendor_id: string;
    platform_id: string;
    management_port: number;
  }[]>`
    select vendor_id, platform_id, management_port from device where id = ${deviceId}`;

  const vendorId = mapeamento?.vendorId ?? atual!.vendor_id;
  const platformId = mapeamento?.platformId ?? atual!.platform_id;
  const porta = mapeamento ? portaPadrao(mapeamento.platformId) : atual!.management_port;

  const [dup] = await tx<{ id: string }[]>`
    select id from device
     where nautobot_external_id = ${entrada.nautobotExternalId}
       and id <> ${deviceId}
       and archived_at is null`;
  if (dup) throw new PromocaoError("nautobot_id_em_uso");

  await tx`
    update device set
      name = ${entrada.name},
      site = ${entrada.site},
      management_address = ${entrada.managementAddress},
      management_port = ${porta},
      vendor_id = ${vendorId},
      platform_id = ${platformId},
      serial_number = ${entrada.serial},
      nautobot_external_id = ${entrada.nautobotExternalId},
      inventory_state = 'reconciled',
      updated_at = now()
     where id = ${deviceId}`;

  await recordAudit(tx, escopo, {
    action: "device.promote",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      nautobot_external_id: entrada.nautobotExternalId,
    },
    correlationId,
  });

  return { deviceId, inventoryState: "reconciled" };
}

export async function resolverCandidato(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  candidateId: string,
  decisao: "confirm" | "reject",
): Promise<{ status: string; deviceId?: string }> {
  const [cand] = await tx<{
    id: string;
    local_device_id: string;
    nautobot_external_id: string;
    nautobot_name: string;
    nautobot_site: string;
    nautobot_address: string;
    status: string;
  }[]>`
    select * from reconciliation_candidate
     where id = ${candidateId} and status = 'pending'`;
  if (!cand) throw new PromocaoError("candidato_inexistente");

  if (decisao === "reject") {
    await tx`
      update reconciliation_candidate set
        status = 'rejected', resolved_at = now(), resolved_by = ${atorId}
       where id = ${candidateId}`;
    await recordAudit(tx, escopo, {
      action: "reconciliation.candidate.resolve",
      outcome: "sucesso",
      actorId: atorId,
      targetType: "reconciliation_candidate",
      targetId: candidateId,
      params: { candidate_id: candidateId, decision: "reject" },
      correlationId,
    });
    return { status: "rejected" };
  }

  await promoverDispositivo(tx, escopo, atorId, correlationId, cand.local_device_id, {
    nautobotExternalId: cand.nautobot_external_id,
    name: cand.nautobot_name,
    site: cand.nautobot_site,
    managementAddress: cand.nautobot_address,
    manufacturer: null,
    model: null,
    serial: null,
    confirm: true,
  });

  await tx`
    update reconciliation_candidate set
      status = 'confirmed', resolved_at = now(), resolved_by = ${atorId}
     where id = ${candidateId}`;

  await recordAudit(tx, escopo, {
    action: "reconciliation.candidate.resolve",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "reconciliation_candidate",
    targetId: candidateId,
    params: { candidate_id: candidateId, decision: "confirm", device_id: cand.local_device_id },
    correlationId,
  });

  return { status: "confirmed", deviceId: cand.local_device_id };
}
