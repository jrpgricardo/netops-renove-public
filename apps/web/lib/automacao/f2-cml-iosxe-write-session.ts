import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { isCmlIosxeVlanHwPlaybookSlug } from "./cml-iosxe-playbook-slugs.js";
import { bindingLabUnicoParaGate } from "./sc134-write-session.js";
import type {
  AutomationLabBinding,
  AutomationWriteSession,
} from "./write-session-shape.js";

function codigoPostgres(erro: unknown): string | undefined {
  if (erro && typeof erro === "object" && "code" in erro) {
    const code = (erro as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/**
 * F2 / SC-CML-IOSXE-W — sessão escrita CML IOS-XE (server-side).
 *
 * Padrão T1265, tabela e IDs **distintos** de SC-134.
 * `lab_cml_iosxe_vlan` ou slug HW CML exige linha ativa em
 * `automation_f2_cml_iosxe_write_session`.
 *
 * B-044-F2: create exige `device_id`; match live é fail-closed (só UUID exato).
 * Proibido: cookie, header livre, env como autorização; reutilizar
 * `automation_sc134_write_session` / `alvoRequerSessaoEscritaSc134`.
 */

export const LAB_CLASS_CML_IOSXE_VLAN = "lab_cml_iosxe_vlan";

/** Janela máxima da sessão F2 (2h) — alinhado ao prep SC-134. */
export const F2_CML_IOSXE_WRITE_SESSION_MAX_MS = 2 * 60 * 60 * 1000;

/** Alias em minutos (consumidores externos). */
export const F2_CML_IOSXE_SESSION_MAX_MINUTES =
  F2_CML_IOSXE_WRITE_SESSION_MAX_MS / 60_000;

/** Alias do shape compartilhado B-045c (tabela F2 CML). */
export type F2CmlIosxeWriteSession = AutomationWriteSession;

export type BindingLabF2 = AutomationLabBinding;

/**
 * Gate por lab_class CML. Slug HW é tratado via
 * `alvoRequerSessaoEscritaF2PorBindingOuSlug`.
 */
export function alvoRequerSessaoEscritaF2(
  binding: BindingLabF2 | null | undefined,
): boolean {
  return binding?.lab_class === LAB_CLASS_CML_IOSXE_VLAN;
}

/** Alias explícito (nome longo). */
export const alvoRequerSessaoEscritaF2CmlIosxe = alvoRequerSessaoEscritaF2;

export function playbookRequerSessaoEscritaF2CmlIosxe(
  slug: string | null | undefined,
): boolean {
  return isCmlIosxeVlanHwPlaybookSlug(slug);
}

/** lab_class CML **ou** slug playbook HW CML. */
export function alvoRequerSessaoEscritaF2PorBindingOuSlug(
  binding: BindingLabF2 | null | undefined,
  playbookSlug?: string | null,
): boolean {
  return (
    alvoRequerSessaoEscritaF2(binding)
    || playbookRequerSessaoEscritaF2CmlIosxe(playbookSlug)
  );
}

/**
 * B-044-F2: fail-closed no caminho live — só casa `device_id` exato.
 * Sessões históricas com `device_id` nulo (pré-remediação) deixam de autorizar HW
 * sem reescrever linhas; listagem/auditoria preservam o histórico.
 */
export async function carregarSessaoEscritaF2Ativa(
  tx: postgres.TransactionSql,
  agora: Date = new Date(),
  deviceId?: string | null,
): Promise<F2CmlIosxeWriteSession | null> {
  if (!deviceId) {
    return null;
  }
  const [row] = await tx<F2CmlIosxeWriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_f2_cml_iosxe_write_session
     where status = 'ativa'
       and starts_at <= ${agora}
       and ends_at > ${agora}
       and device_id = ${deviceId}::uuid
     order by starts_at desc
     limit 1`;
  return row ?? null;
}

export const carregarSessaoEscritaF2CmlIosxeAtiva = carregarSessaoEscritaF2Ativa;

/**
 * Fail-closed no execute/rollback CML: sem sessão ativa → DomainError 409
 * `f2_cml_iosxe_sessao_obrigatoria`.
 */
export async function assertSessaoEscritaF2ParaHw(
  tx: postgres.TransactionSql,
  binding: BindingLabF2 | null,
  playbookSlug: string | null | undefined,
  deviceId: string | null,
  agora: Date = new Date(),
): Promise<F2CmlIosxeWriteSession | null> {
  if (!alvoRequerSessaoEscritaF2PorBindingOuSlug(binding, playbookSlug)) {
    return null;
  }
  const sessao = await carregarSessaoEscritaF2Ativa(tx, agora, deviceId);
  if (!sessao) {
    throw new DomainError(409, "f2_cml_iosxe_sessao_obrigatoria");
  }
  return sessao;
}

export async function assertSessaoEscritaF2CmlIosxe(
  tx: postgres.TransactionSql,
  opts: {
    binding: BindingLabF2 | null;
    playbookSlug?: string | null;
    deviceId: string | null;
    agora?: Date;
  },
): Promise<F2CmlIosxeWriteSession | null> {
  return assertSessaoEscritaF2ParaHw(
    tx,
    opts.binding,
    opts.playbookSlug ?? null,
    opts.deviceId,
    opts.agora ?? new Date(),
  );
}

export async function criarSessaoEscritaF2CmlIosxe(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: {
    starts_at: Date;
    ends_at: Date;
    justification: string;
    backup_ref?: string | null;
    /** B-044-F2: obrigatório — sessão sem device não libera execute HW. */
    device_id: string;
  },
  correlationId: string,
): Promise<F2CmlIosxeWriteSession> {
  const justification = input.justification.trim();
  if (justification.length < 5) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (!(input.ends_at > input.starts_at)) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const duracaoMs = input.ends_at.getTime() - input.starts_at.getTime();
  if (duracaoMs > F2_CML_IOSXE_WRITE_SESSION_MAX_MS) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (input.ends_at.getTime() <= Date.now()) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const deviceId = input.device_id?.trim() ?? "";
  if (!deviceId) {
    throw new DomainError(400, "requisicao_malformada");
  }

  // RLS devolve vazio para device de outra org/ambiente. Sem isto o binding
  // visível no escopo do chamador basta para o INSERT ocupar o índice da 0055.
  const [device] = await tx<{ id: string }[]>`
    select id
      from device
     where id = ${deviceId}::uuid
       and archived_at is null
     limit 1`;
  if (!device) throw new DomainError(404, "dispositivo_nao_encontrado");

  const binding = await bindingLabUnicoParaGate(tx, deviceId);
  if (!alvoRequerSessaoEscritaF2(binding)) {
    throw new DomainError(409, "alvo_nao_laboratorio");
  }

  // Índice único é status = 'ativa'. Janela vencida não autoriza o execute
  // e, se permanecer ativa, o create seguinte toma 409 para sempre.
  // WRITE ainda preso não sai daqui: a revogação já exige cleanup.
  const vencidas = await tx<{ id: string }[]>`
    update automation_f2_cml_iosxe_write_session
       set status = 'expirada'
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
       and ends_at <= now()
       and binding_state in ('nenhum', 'ro_restaurada')
    returning id`;
  for (const vencida of vencidas) {
    await recordAudit(tx, escopo, {
      action: "automation.f2_cml_iosxe_write_session.expired",
      outcome: "sucesso",
      actorId,
      targetType: "automation_f2_cml_iosxe_write_session",
      targetId: vencida.id,
      params: {
        session_id: vencida.id,
        correlation_id: correlationId,
      },
      correlationId,
    });
  }

  const [ativa] = await tx<{ id: string }[]>`
    select id
      from automation_f2_cml_iosxe_write_session
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
     limit 1`;
  if (ativa) throw new DomainError(409, "cml_sessao_ativa_existente");

  let row: F2CmlIosxeWriteSession;
  try {
    // Mesma razão da sessão Forti: 23505 capturado na transação externa
    // vira HTTP 500 quando a rota devolve o 409 sem relançar.
    const [inserida] = await tx.savepoint((sp) => sp<F2CmlIosxeWriteSession[]>`
      insert into automation_f2_cml_iosxe_write_session
        (org_id, environment_id, starts_at, ends_at, status, authorized_by,
         justification, backup_ref, device_id)
      values
        (${escopo.orgId}, ${escopo.environmentId}, ${input.starts_at}, ${input.ends_at},
         'ativa', ${actorId}, ${justification},
         ${input.backup_ref ?? null}, ${deviceId})
      returning id, starts_at, ends_at, status, authorized_by, justification,
                backup_ref, device_id, created_at, revoked_at, revoked_by`);
    if (!inserida) throw new Error("sessão F2 CML IOS-XE não persistida");
    row = inserida;
  } catch (erro) {
    if (codigoPostgres(erro) === "23505") {
      throw new DomainError(409, "cml_sessao_ativa_existente");
    }
    if (codigoPostgres(erro) === "23503") {
      throw new DomainError(404, "dispositivo_nao_encontrado");
    }
    throw erro;
  }

  await recordAudit(tx, escopo, {
    action: "automation.f2_cml_iosxe_write_session.created",
    outcome: "sucesso",
    actorId,
    targetType: "automation_f2_cml_iosxe_write_session",
    targetId: row.id,
    params: {
      session_id: row.id,
      starts_at: row.starts_at.toISOString(),
      ends_at: row.ends_at.toISOString(),
      device_id: row.device_id,
      backup_ref: row.backup_ref,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return row;
}

export async function revogarSessaoEscritaF2CmlIosxe(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  sessionId: string,
  correlationId: string,
): Promise<F2CmlIosxeWriteSession> {
  const [row] = await tx<F2CmlIosxeWriteSession[]>`
    update automation_f2_cml_iosxe_write_session
       set status = 'revogada',
           revoked_at = now(),
           revoked_by = ${actorId}
     where id = ${sessionId}
       and status = 'ativa'
       and binding_state in ('nenhum', 'ro_restaurada')
    returning id, starts_at, ends_at, status, authorized_by, justification,
              backup_ref, device_id, created_at, revoked_at, revoked_by`;
  if (!row) {
    const [atual] = await tx<{ binding_state: string | null }[]>`
      select binding_state
        from automation_f2_cml_iosxe_write_session
       where id = ${sessionId}
       limit 1`;
    if (
      atual?.binding_state === "write_temporario"
      || atual?.binding_state === "inconsistente_bloqueado"
    ) {
      throw new DomainError(409, "cml_cleanup_pendente");
    }
    throw new DomainError(404, "sessao_nao_encontrada");
  }

  await recordAudit(tx, escopo, {
    action: "automation.f2_cml_iosxe_write_session.revoked",
    outcome: "sucesso",
    actorId,
    targetType: "automation_f2_cml_iosxe_write_session",
    targetId: row.id,
    params: {
      session_id: row.id,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return row;
}

export async function listarSessoesEscritaF2CmlIosxe(
  tx: postgres.TransactionSql,
): Promise<{ items: F2CmlIosxeWriteSession[] }> {
  const items = await tx<F2CmlIosxeWriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_f2_cml_iosxe_write_session
     order by created_at desc
     limit 50`;
  return { items };
}
