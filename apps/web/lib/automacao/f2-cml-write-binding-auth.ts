/**
 * Aplica a FSM de binding CML dentro da transação da execução.
 * O pré-check não chama este módulo. WRITE persistente não passa em `decidirBindCml`.
 */

import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import {
  bindWrite,
  F2_CML_IOSXE_ALIAS_RO,
  F2_CML_IOSXE_ALIAS_WRITE,
  restoreRo,
  type F2WriteBindResult,
} from "./f2-cml-iosxe-write-binding.js";
import {
  decidirBindCml,
  type CmlBindingPurpose,
  type CmlBindingState,
  type PosturaAliasCml,
  type SessaoBindCml,
} from "./f2-cml-write-binding-fsm.js";

type SessaoRow = {
  id: string;
  status: "ativa" | "revogada";
  starts_at: Date;
  ends_at: Date;
  device_id: string | null;
  binding_state: CmlBindingState | null;
  binding_correlation_id: string | null;
  execute_binding_consumed: boolean | null;
  rollback_binding_consumed: boolean | null;
};

function postura(alias: string | null | undefined): PosturaAliasCml {
  if (!alias) return "ausente";
  if (alias === F2_CML_IOSXE_ALIAS_WRITE) return "write";
  if (alias === F2_CML_IOSXE_ALIAS_RO) return "ro";
  return "outro";
}

function paraSessao(row: SessaoRow): SessaoBindCml {
  return {
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    device_id: row.device_id,
    binding_state: row.binding_state ?? "nenhum",
    binding_correlation_id: row.binding_correlation_id,
    execute_binding_consumed: row.execute_binding_consumed === true,
    rollback_binding_consumed: row.rollback_binding_consumed === true,
  };
}

async function auditarTransicao(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  sessionId: string,
  deviceId: string,
  purpose: CmlBindingPurpose,
  fromState: string,
  toState: string,
  outcome: "sucesso" | "negado" | "falha",
  reason: string | null,
): Promise<void> {
  await recordAudit(tx, escopo, {
    action: "automation.f2_cml_write_binding.transition",
    outcome,
    actorId: atorId,
    targetType: "automation_f2_cml_iosxe_write_session",
    targetId: sessionId,
    params: {
      session_id: sessionId,
      device_id: deviceId,
      purpose,
      from_state: fromState,
      to_state: toState,
      correlation_id: correlationId,
      ...(reason ? { reason } : {}),
    },
    correlationId,
  });
}

export async function withF2CmlIosxeWriteBindingAutorizado<T>(
  tx: postgres.TransactionSql,
  escopo: Scope,
  atorId: string,
  correlationId: string,
  deviceId: string,
  purpose: CmlBindingPurpose,
  fn: (bound: F2WriteBindResult) => Promise<T>,
  opcoes?: { adiarConsumoExecute?: boolean; adiarConsumoRollback?: boolean },
): Promise<T> {
  const [row] = await tx<SessaoRow[]>`
    select id, status, starts_at, ends_at, device_id, binding_state,
           binding_correlation_id, execute_binding_consumed, rollback_binding_consumed
      from automation_f2_cml_iosxe_write_session
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
     order by starts_at desc
     limit 1
     for update`;

  const [aliasRow] = await tx<{ alias: string | null }[]>`
    select k.alias
      from device d
      left join credential k on k.id = d.credential_id
     where d.id = ${deviceId}::uuid
       and d.archived_at is null
     limit 1`;

  const sessao = row ? paraSessao(row) : null;
  const decisao = decidirBindCml({
    agora: new Date(),
    deviceId,
    correlationId,
    purpose,
    alias: aliasRow ? postura(aliasRow.alias) : "ausente",
    sessao,
  });
  if (!decisao.ok) {
    if (row) {
      await auditarTransicao(
        tx,
        escopo,
        atorId,
        correlationId,
        row.id,
        deviceId,
        purpose,
        sessao?.binding_state ?? "nenhum",
        sessao?.binding_state ?? "nenhum",
        "negado",
        decisao.code,
      );
    }
    throw new DomainError(decisao.status, decisao.code);
  }

  let bound: F2WriteBindResult;
  try {
    bound = await bindWrite(tx, escopo, atorId, correlationId, deviceId);
  } catch (err) {
    if (err instanceof DomainError && err.code === "device_ja_apontando_write") {
      throw new DomainError(409, "cml_write_persistente_proibido");
    }
    throw err;
  }

  await tx`
    update automation_f2_cml_iosxe_write_session
       set binding_state = 'write_temporario',
           binding_correlation_id = ${correlationId},
           binding_purpose = ${purpose}
     where id = ${row!.id}`;
  await auditarTransicao(
    tx,
    escopo,
    atorId,
    correlationId,
    row!.id,
    deviceId,
    purpose,
    sessao?.binding_state ?? "nenhum",
    "write_temporario",
    "sucesso",
    null,
  );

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
      // Consumir só se o trabalho terminou. Pré-check ou launch que lança
      // DomainError ainda restaura RO, mas a rota devolve o erro dentro do
      // begin: marcar rollback_binding_consumed confirmaria a sessão gasta
      // e a ida ficaria em pos_checagem_falhou sem segunda tentativa.
      const trabalhoConcluiu = fnError === undefined;
      const consumirExecute =
        purpose === "execute" && trabalhoConcluiu && opcoes?.adiarConsumoExecute !== true;
      const consumirRollback =
        purpose === "rollback" && trabalhoConcluiu && opcoes?.adiarConsumoRollback !== true;
      await tx`
        update automation_f2_cml_iosxe_write_session
           set binding_state = 'ro_restaurada',
               execute_binding_consumed = execute_binding_consumed or ${consumirExecute},
               rollback_binding_consumed = rollback_binding_consumed or ${consumirRollback}
         where id = ${row!.id}`;
      await auditarTransicao(
        tx,
        escopo,
        atorId,
        correlationId,
        row!.id,
        deviceId,
        purpose,
        "write_temporario",
        "ro_restaurada",
        "sucesso",
        null,
      );
    } catch (restoreErr) {
      await tx`
        update automation_f2_cml_iosxe_write_session
           set binding_state = 'inconsistente_bloqueado'
         where id = ${row!.id}`;
      await auditarTransicao(
        tx,
        escopo,
        atorId,
        correlationId,
        row!.id,
        deviceId,
        purpose,
        "write_temporario",
        "inconsistente_bloqueado",
        "falha",
        "cml_write_inconsistente_bloqueado",
      );
      // A rota relança este código (restoreFortiNaoPodeConfirmar) para o
      // begin desfazer o bind WRITE. Devolver Response confirmaria o primary.
      const bloqueio = new DomainError(500, "cml_write_inconsistente_bloqueado");
      if (fnError !== undefined) {
        throw new AggregateError([fnError, restoreErr, bloqueio], "cml_write_inconsistente_bloqueado");
      }
      throw bloqueio;
    }
  }
  if (fnError !== undefined) {
    if (fnError instanceof Error) throw fnError;
    throw new DomainError(409, "cml_write_inconsistente_bloqueado");
  }
  return result as T;
}
