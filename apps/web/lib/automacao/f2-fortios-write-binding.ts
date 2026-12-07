import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import {
  F2_FORTIOS_ALIAS_RO,
  F2_FORTIOS_ALIAS_WRITE,
  F2_FORTIOS_LAB_CLASS_HW,
} from "./f2-fortios-prep.js";
import { bindingLabUnicoParaGate } from "./sc134-write-session.js";

/**
 * F2 / SC-FTG-W — binding temporário WRITE no device lab FortiOS.
 *
 * O pré-check HW (`precheck.ts`) exige `credential.alias === 'fortigate-lab-write'`
 * no `device.credential_id`. Em repouso o device aponta para RO
 * (`fortigate-lab-ro`). Este helper troca o ponteiro só na janela F2 e restaura
 * RO em sucesso, falha ou interrupt (try/finally).
 *
 * Paridade CML: `f2-cml-iosxe-write-binding.ts` — mesmo contrato trap/finally,
 * aliases e lab_class distintos (SC-FTG-W ≠ SC-CML-IOSXE-W).
 *
 * Segurança:
 * - Nunca lê nem imprime valor do cofre — só metadata PG (id, alias, status).
 * - Não usa `atualizarDispositivo`: aquele caminho marca `validation_required`
 *   e quebraria o pré-check (`validation_state === 'validated'`). O swap lab
 *   preserva validation_state / credential_version_at_validation.
 * - Após cleanup, WRITE **não** permanece como primary.
 *
 * Trap / finally:
 * ```ts
 * await withF2FortiosWriteBinding(tx, escopo, atorId, corrId, deviceId, async () => {
 *   // launch / pré-check / 3+1 — device aponta para WRITE
 * });
 * // ao sair (return, throw ou interrupt controlado), restoreRo já rodou
 * ```
 * Preferir `withF2FortiosWriteBinding` a chamar bind/restore manuais. Se
 * chamar na mão: `try { bindWrite; … } finally { restoreRo }`.
 */

export { F2_FORTIOS_ALIAS_WRITE, F2_FORTIOS_ALIAS_RO };

/** lab_class do path address_object (sim e HW compartilham; ≠ policy legado). */
export const F2_FORTIOS_LAB_CLASS = F2_FORTIOS_LAB_CLASS_HW;

/** Aliases estáveis usados por testes/sessão F2. */
export const F2_FORTIOS_WRITE_ALIAS = F2_FORTIOS_ALIAS_WRITE;
export const F2_FORTIOS_RO_ALIAS = F2_FORTIOS_ALIAS_RO;

const PLATAFORMAS_FORTIOS = new Set(["fortios"]);

export type F2FortiosWriteBindResult = {
  deviceId: string;
  previousCredentialId: string;
  writeCredentialId: string;
  writeAlias: typeof F2_FORTIOS_ALIAS_WRITE;
  roAlias: typeof F2_FORTIOS_ALIAS_RO;
  previousAlias: string;
  host: string;
};

/** Snapshot compatível com chamadas `bindF2FortiosWriteCredential`. */
export type F2FortiosWriteBindingSnapshot = {
  deviceId: string;
  previousCredentialId: string;
  writeCredentialId: string;
  previousAlias: string;
  writeAlias: string;
};

export type F2FortiosWriteRestoreResult = {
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
  if (!PLATAFORMAS_FORTIOS.has(device.platform_id)) {
    throw new DomainError(422, "plataforma_nao_fortios");
  }
  if (binding?.lab_class !== F2_FORTIOS_LAB_CLASS) {
    throw new DomainError(422, "alvo_nao_laboratorio_fortios");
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
 * Vincula `fortigate-lab-write` ao device lab (fortios + lab_fortios_address_object).
 * Fail-closed se WRITE ausente, WRITE === RO, plataforma errada ou sem binding.
 */
export async function bindWrite(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
): Promise<F2FortiosWriteBindResult> {
  const device = await carregarDevice(tx, deviceId);
  if (!device.credential_id) {
    throw new DomainError(422, "device_sem_credencial");
  }
  const binding = await bindingLabUnicoParaGate(tx, deviceId);
  assertAlvoF2(device, binding);

  const write = await credencialPorAlias(tx, F2_FORTIOS_ALIAS_WRITE);
  if (!write) throw new DomainError(422, "credencial_write_ausente");
  const ro = await credencialPorAlias(tx, F2_FORTIOS_ALIAS_RO);
  if (!ro) throw new DomainError(422, "credencial_ro_ausente");
  if (write.id === ro.id) {
    throw new DomainError(422, "credencial_write_igual_ro");
  }

  const atual = await credencialPorId(tx, device.credential_id);
  const aliasAtual = atual?.alias ?? device.credential_alias;
  if (device.credential_id === write.id || aliasAtual === F2_FORTIOS_ALIAS_WRITE) {
    throw new DomainError(409, "device_ja_apontando_write");
  }
  if (aliasAtual !== F2_FORTIOS_ALIAS_RO) {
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
      credential_alias: F2_FORTIOS_ALIAS_WRITE,
      credential_id: write.id,
      previous_credential_id: previousCredentialId,
      correlation_id: correlationId,
    },
    correlationId,
  });
  await recordAudit(tx, escopo, {
    action: "device.f2_fortios_write_bind",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      from_alias: F2_FORTIOS_ALIAS_RO,
      to_alias: F2_FORTIOS_ALIAS_WRITE,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return {
    deviceId,
    previousCredentialId,
    writeCredentialId: write.id,
    writeAlias: F2_FORTIOS_ALIAS_WRITE,
    roAlias: F2_FORTIOS_ALIAS_RO,
    previousAlias: F2_FORTIOS_ALIAS_RO,
    host: device.management_address,
  };
}

/**
 * Restaura `previousCredentialId` (deve ser alias RO). Fail-closed se o
 * alvo de restore não for `fortigate-lab-ro`.
 */
export async function restoreRo(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  previousCredentialId: string,
): Promise<F2FortiosWriteRestoreResult> {
  const device = await carregarDevice(tx, deviceId);
  const previous = await credencialPorId(tx, previousCredentialId);
  if (!previous || previous.status !== "ativa") {
    throw new DomainError(422, "credencial_ro_restore_invalida");
  }
  if (previous.alias !== F2_FORTIOS_ALIAS_RO) {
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
  if (!apos?.credential_id || apos.alias === F2_FORTIOS_ALIAS_WRITE) {
    throw new DomainError(500, "restore_deixou_write_como_primary");
  }
  if (apos.alias !== F2_FORTIOS_ALIAS_RO) {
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
      credential_alias: F2_FORTIOS_ALIAS_RO,
      credential_id: previous.id,
      previous_credential_id: previousCredentialId,
      correlation_id: correlationId,
    },
    correlationId,
  });
  await recordAudit(tx, escopo, {
    action: "device.f2_fortios_write_restore",
    outcome: "sucesso",
    actorId: atorId,
    targetType: "device",
    targetId: deviceId,
    params: {
      device_id: deviceId,
      restored_alias: F2_FORTIOS_ALIAS_RO,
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

const RESTORE_FORTI_NAO_CONFIRMA = new Set([
  "restore_deixou_write_como_primary",
  "restore_alias_inesperado",
  "credencial_ro_restore_invalida",
  "restore_nao_e_alias_ro",
  // O wrapper CML troca o erro do restore por este código. Sem ele, a rota
  // devolve 500 dentro do begin e o device permanece na credencial WRITE.
  "cml_write_inconsistente_bloqueado",
]);

/**
 * Falha de restore não pode virar Response dentro do `sql.begin`.
 * O callback que devolve encerra a transação e confirmaria o bind WRITE.
 * Relançar desfaz o primary. Vale para Forti e para o bloqueio CML.
 */
export function restoreFortiNaoPodeConfirmar(err: unknown): boolean {
  return err instanceof DomainError && RESTORE_FORTI_NAO_CONFIRMA.has(err.code);
}

/**
 * Janela F2: bind → fn → restore no `finally` (sucesso, throw ou early return).
 * Se restore falhar após erro da fn, lança AggregateError.
 */
export async function withF2FortiosWriteBinding<T>(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  fn: (bound: F2FortiosWriteBindResult) => Promise<T>,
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
          "f2_fortios_write_binding_restore_falhou_apos_erro",
        );
      }
      throw restoreErr;
    }
  }
  if (fnError !== undefined) {
    if (fnError instanceof Error) throw fnError;
    throw new Error("f2_fortios_write_binding_fn_falhou");
  }
  return result as T;
}

/** Compat: ordem `(tx, escopo, actorId, deviceId, correlationId)`. */
export async function bindF2FortiosWriteCredential(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  deviceId: string,
  correlationId: string,
): Promise<F2FortiosWriteBindingSnapshot> {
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
export async function restoreF2FortiosRoCredential(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  snapshot: Pick<
    F2FortiosWriteBindingSnapshot,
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
