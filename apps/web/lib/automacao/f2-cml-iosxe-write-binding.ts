import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { bindingLabUnicoParaGate } from "./sc134-write-session.js";

/**
 * F2 / SC-CML-IOSXE-W — binding temporário WRITE no device lab CML IOS-XE.
 *
 * O pré-check HW (`precheck.ts`) exige `credential.alias === 'cml-iosxe-lab-write'`
 * no `device.credential_id`. Em repouso o device aponta para RO
 * (`cml-iosxe-lab-ro`). Este helper troca o ponteiro só na janela F2 e restaura
 * RO em sucesso, falha ou interrupt (try/finally).
 *
 * Segurança:
 * - Nunca lê nem imprime valor do cofre — só metadata PG (id, alias, status).
 * - Não usa `atualizarDispositivo`: aquele caminho marca `validation_required`
 *   e quebraria o pré-check (`validation_state === 'validated'`). O swap lab
 *   preserva validation_state / credential_version_at_validation.
 * - Após cleanup, WRITE **não** permanece como primary.
 *
 * Trap / finally (contrato para Agente D):
 * ```ts
 * await withF2CmlIosxeWriteBinding(tx, escopo, atorId, corrId, deviceId, async () => {
 *   // launch / pré-check / 3+1 — device aponta para WRITE
 * });
 * // ao sair (return, throw ou interrupt controlado), restoreRo já rodou
 * ```
 * Preferir `withF2CmlIosxeWriteBinding` a chamar bind/restore manuais. Se
 * chamar na mão: `try { bindWrite; … } finally { restoreRo }`.
 */

export const F2_CML_IOSXE_ALIAS_WRITE = "cml-iosxe-lab-write" as const;
export const F2_CML_IOSXE_ALIAS_RO = "cml-iosxe-lab-ro" as const;
export const F2_CML_IOSXE_LAB_CLASS = "lab_cml_iosxe_vlan" as const;

/** Aliases estáveis usados por testes/sessão F2 paralelos. */
export const F2_CML_IOSXE_WRITE_ALIAS = F2_CML_IOSXE_ALIAS_WRITE;
export const F2_CML_IOSXE_RO_ALIAS = F2_CML_IOSXE_ALIAS_RO;

const PLATAFORMAS_IOS_XE = new Set(["ios-xe", "cisco_ios_xe"]);

export type F2WriteBindResult = {
  deviceId: string;
  previousCredentialId: string;
  writeCredentialId: string;
  writeAlias: typeof F2_CML_IOSXE_ALIAS_WRITE;
  roAlias: typeof F2_CML_IOSXE_ALIAS_RO;
  previousAlias: string;
  host: string;
};

/** Snapshot compatível com chamadas `bindF2CmlIosxeWriteCredential`. */
export type F2WriteBindingSnapshot = {
  deviceId: string;
  previousCredentialId: string;
  writeCredentialId: string;
  previousAlias: string;
  writeAlias: string;
};

export type F2WriteRestoreResult = {
  deviceId: string;
  restoredCredentialId: string;
  restoredAlias: string;
  host: string;
};

type DeviceRow = {
  id: string;
  name: string;
  management_address: string;
  platform_id: string;
  credential_id: string | null;
  credential_alias: string | null;
  validation_state: string;
};

type CredRow = { id: string; alias: string; status: string };

async function carregarDevice(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<DeviceRow> {
  const [row] = await tx<{
    id: string;
    name: string;
    management_address: string;
    platform_id: string;
    credential_id: string | null;
    validation_state: string;
  }[]>`
    select id, name, management_address, platform_id, credential_id, validation_state
      from device
     where id = ${deviceId} and archived_at is null
     limit 1`;
  if (!row) throw new DomainError(404, "dispositivo_nao_encontrado");
  let credential_alias: string | null = null;
  if (row.credential_id) {
    const cred = await credencialPorId(tx, row.credential_id);
    credential_alias = cred?.alias ?? null;
  }
  return { ...row, credential_alias };
}

async function credencialPorAlias(
  tx: postgres.TransactionSql,
  alias: string,
): Promise<CredRow | null> {
  const [row] = await tx<CredRow[]>`
    select id, alias, status
      from credential
     where alias = ${alias}
       and status = 'ativa'
     limit 1`;
  return row ?? null;
}

async function credencialPorId(
  tx: postgres.TransactionSql,
  id: string,
): Promise<CredRow | null> {
  const [row] = await tx<CredRow[]>`
    select id, alias, status
      from credential
     where id = ${id}
     limit 1`;
  return row ?? null;
}

function assertAlvoF2(
  device: DeviceRow,
  binding: { lab_class: string } | null,
): void {
  if (!PLATAFORMAS_IOS_XE.has(device.platform_id)) {
    throw new DomainError(422, "plataforma_nao_iosxe");
  }
  if (binding?.lab_class !== F2_CML_IOSXE_LAB_CLASS) {
    throw new DomainError(422, "alvo_nao_laboratorio_cml_iosxe");
  }
}

async function apontarCredencial(
  tx: postgres.TransactionSql,
  deviceId: string,
  credentialId: string,
): Promise<void> {
  // Só credential_id — NÃO alterar validation_state (ver cabeçalho).
  const [updated] = await tx<{ id: string }[]>`
    update device
       set credential_id = ${credentialId}::uuid,
           updated_at = now()
     where id = ${deviceId}
       and archived_at is null
     returning id`;
  if (!updated) throw new DomainError(404, "dispositivo_nao_encontrado");
}

/**
 * Vincula `cml-iosxe-lab-write` ao device lab (ios-xe + lab_cml_iosxe_vlan).
 * Fail-closed se WRITE ausente, WRITE === RO, plataforma errada ou sem binding.
 */
export async function bindWrite(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
): Promise<F2WriteBindResult> {
  const device = await carregarDevice(tx, deviceId);
  if (!device.credential_id) {
    throw new DomainError(422, "device_sem_credencial");
  }
  const binding = await bindingLabUnicoParaGate(tx, deviceId);
  assertAlvoF2(device, binding);

  const write = await credencialPorAlias(tx, F2_CML_IOSXE_ALIAS_WRITE);
  if (!write) throw new DomainError(422, "credencial_write_ausente");
  const ro = await credencialPorAlias(tx, F2_CML_IOSXE_ALIAS_RO);
  if (!ro) throw new DomainError(422, "credencial_ro_ausente");
  if (write.id === ro.id) {
    throw new DomainError(422, "credencial_write_igual_ro");
  }

  const atual = await credencialPorId(tx, device.credential_id);
  const aliasAtual = atual?.alias ?? device.credential_alias;
  if (device.credential_id === write.id || aliasAtual === F2_CML_IOSXE_ALIAS_WRITE) {
    throw new DomainError(409, "device_ja_apontando_write");
  }
  if (aliasAtual !== F2_CML_IOSXE_ALIAS_RO) {
    throw new DomainError(422, "device_credencial_nao_e_ro");
  }

  const previousCredentialId = device.credential_id;
  await apontarCredencial(tx, deviceId, write.id);

  await recordAudit(tx, escopo, {
    action: "device.lab_write_binding",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      host: device.management_address,
      phase: "bind_write",
      credential_alias: F2_CML_IOSXE_ALIAS_WRITE,
      credential_id: write.id,
      previous_credential_id: previousCredentialId,
      correlation_id: correlationId,
    },
    correlationId,
  });
  // Ação espelhada (compat evidência / sessão F2).
  await recordAudit(tx, escopo, {
    action: "device.f2_cml_iosxe_write_bind",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      from_alias: F2_CML_IOSXE_ALIAS_RO,
      to_alias: F2_CML_IOSXE_ALIAS_WRITE,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return {
    deviceId,
    previousCredentialId,
    writeCredentialId: write.id,
    writeAlias: F2_CML_IOSXE_ALIAS_WRITE,
    roAlias: F2_CML_IOSXE_ALIAS_RO,
    previousAlias: F2_CML_IOSXE_ALIAS_RO,
    host: device.management_address,
  };
}

/**
 * Restaura `previousCredentialId` (deve ser alias RO). Fail-closed se o
 * alvo de restore não for `cml-iosxe-lab-ro`.
 */
export async function restoreRo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  previousCredentialId: string,
): Promise<F2WriteRestoreResult> {
  const device = await carregarDevice(tx, deviceId);
  const previous = await credencialPorId(tx, previousCredentialId);
  if (!previous || previous.status !== "ativa") {
    throw new DomainError(422, "credencial_ro_restore_invalida");
  }
  if (previous.alias !== F2_CML_IOSXE_ALIAS_RO) {
    throw new DomainError(422, "restore_nao_e_alias_ro");
  }

  if (device.credential_id !== previous.id) {
    await apontarCredencial(tx, deviceId, previous.id);
  }

  const [apos] = await tx<{ credential_id: string | null; alias: string | null }[]>`
    select d.credential_id, k.alias
      from device d
      left join credential k on k.id = d.credential_id
     where d.id = ${deviceId}
     limit 1`;
  if (!apos?.credential_id || apos.alias === F2_CML_IOSXE_ALIAS_WRITE) {
    throw new DomainError(500, "restore_deixou_write_como_primary");
  }
  if (apos.alias !== F2_CML_IOSXE_ALIAS_RO) {
    throw new DomainError(500, "restore_alias_inesperado");
  }

  await recordAudit(tx, escopo, {
    action: "device.lab_write_binding",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      host: device.management_address,
      phase: "restore_ro",
      credential_alias: F2_CML_IOSXE_ALIAS_RO,
      credential_id: previous.id,
      previous_credential_id: previousCredentialId,
      correlation_id: correlationId,
    },
    correlationId,
  });
  await recordAudit(tx, escopo, {
    action: "device.f2_cml_iosxe_write_restore",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      restored_alias: F2_CML_IOSXE_ALIAS_RO,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return {
    deviceId,
    restoredCredentialId: previous.id,
    restoredAlias: previous.alias,
    host: device.management_address,
  };
}

/**
 * Janela F2: bind → fn → restore no `finally` (sucesso, throw ou early return).
 * Se restore falhar após erro da fn, lança AggregateError.
 */
export async function withF2CmlIosxeWriteBinding<T>(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  fn: (bound: F2WriteBindResult) => Promise<T>,
): Promise<T> {
  const bound = await bindWrite(tx, escopo, atorId, correlationId, deviceId);
  let fnError: unknown;
  let result: T | undefined;
  try {
    result = await fn(bound);
  } catch (err) {
    fnError = err;
  } finally {
    try {
      await restoreRo(
        tx,
        escopo,
        atorId,
        correlationId,
        deviceId,
        bound.previousCredentialId,
      );
    } catch (restoreErr) {
      if (fnError !== undefined) {
        throw new AggregateError(
          [fnError, restoreErr],
          "f2_write_binding_restore_falhou_apos_erro",
        );
      }
      throw restoreErr;
    }
  }
  if (fnError !== undefined) {
    if (fnError instanceof Error) throw fnError;
    throw new Error("f2_write_binding_fn_falhou");
  }
  return result as T;
}

/** Compat: ordem `(tx, escopo, actorId, deviceId, correlationId)`. */
export async function bindF2CmlIosxeWriteCredential(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  deviceId: string,
  correlationId: string,
): Promise<F2WriteBindingSnapshot> {
  const r = await bindWrite(tx, escopo, actorId, correlationId, deviceId);
  return {
    deviceId: r.deviceId,
    previousCredentialId: r.previousCredentialId,
    writeCredentialId: r.writeCredentialId,
    previousAlias: r.previousAlias,
    writeAlias: r.writeAlias,
  };
}

/** Compat: restore via snapshot. */
export async function restoreF2CmlIosxeRoCredential(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  snapshot: Pick<
    F2WriteBindingSnapshot,
    "deviceId" | "previousCredentialId" | "previousAlias"
  >,
  correlationId: string,
): Promise<{ alias: string | null }> {
  const r = await restoreRo(
    tx,
    escopo,
    actorId,
    correlationId,
    snapshot.deviceId,
    snapshot.previousCredentialId,
  );
  return { alias: r.restoredAlias };
}
