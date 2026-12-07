import type postgres from "postgres";
import { decide } from "@/lib/rbac/engine.js";
import { recordAudit } from "@/lib/audit/writer.js";
import type { Scope } from "@/lib/scope/context.js";
import type { Principal } from "@/lib/rbac/engine.js";

/**
 * Confirmação explícita de identidade de host — nunca TOFU automático.
 */

export class ConfirmacaoHostError extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = "ConfirmacaoHostError";
  }
}

export type DispositivoComIdentidade = {
  id: string;
  pendingHostFingerprint: string | null;
  pendingHostFingerprintKind: "ssh" | "tls" | null;
  knownHostFingerprint: string | null;
  hostIdentityConfirmedAt: Date | null;
  validationState: string;
};

export async function buscarIdentidadeHost(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<DispositivoComIdentidade | null> {
  const [linha] = await tx<{
    id: string;
    pending_host_fingerprint: string | null;
    pending_host_fingerprint_kind: "ssh" | "tls" | null;
    known_host_fingerprint: string | null;
    host_identity_confirmed_at: Date | null;
    validation_state: string;
  }[]>`
    select id, pending_host_fingerprint, pending_host_fingerprint_kind,
           known_host_fingerprint, host_identity_confirmed_at, validation_state
      from device where id = ${deviceId} and archived_at is null`;
  if (!linha) return null;
  return {
    id: linha.id,
    pendingHostFingerprint: linha.pending_host_fingerprint,
    pendingHostFingerprintKind: linha.pending_host_fingerprint_kind,
    knownHostFingerprint: linha.known_host_fingerprint,
    hostIdentityConfirmedAt: linha.host_identity_confirmed_at,
    validationState: linha.validation_state,
  };
}

export async function confirmarIdentidadeHost(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  principal: Principal,
  correlationId: string,
  deviceId: string,
): Promise<DispositivoComIdentidade> {
  if (!decide(principal, "device.host_identity.confirm").allowed) {
    await recordAudit(tx, escopo, {
      action: "device.host_identity.confirm",
      outcome: "negado",
      actorId: atorId,
      targetType: "device",
      targetId: deviceId,
      params: { device_id: deviceId, reason: "sem_permissao" },
      correlationId,
    });
    throw new ConfirmacaoHostError("sem_permissao");
  }

  const atual = await buscarIdentidadeHost(tx, deviceId);
  if (!atual) throw new ConfirmacaoHostError("dispositivo_inexistente");
  if (!atual.pendingHostFingerprint) {
    throw new ConfirmacaoHostError("identidade_nao_pendente");
  }

  const fp = atual.pendingHostFingerprint;
  const fpKind = atual.pendingHostFingerprintKind!;

  const [linha] = await tx<{ validation_state: string }[]>`
    update device set
      known_host_fingerprint = ${fp},
      pending_host_fingerprint = null,
      pending_host_fingerprint_kind = null,
      host_identity_confirmed_at = now(),
      validation_state = case
        when validation_state = 'not_validated' then 'validated'
        else validation_state
      end,
      updated_at = now()
    where id = ${deviceId} and archived_at is null
      and pending_host_fingerprint is not null
    returning validation_state`;

  if (!linha) throw new ConfirmacaoHostError("identidade_nao_pendente");

  await recordAudit(tx, escopo, {
    action: "device.host_identity.confirm",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      fingerprint_kind: fpKind,
    },
    correlationId,
  });

  const depois = await buscarIdentidadeHost(tx, deviceId);
  return depois!;
}
