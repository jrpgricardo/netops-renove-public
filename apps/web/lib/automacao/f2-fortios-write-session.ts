import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import { F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS } from "./f2-fortios-prep.js";
import {
  assertPrecondsFatuaisCreateF2Fortios,
  deviceIdEhUuidF2Fortios,
  type F2FortiosCreatePreflightSnapshot,
} from "./f2-fortios-create-preflight.js";
import type { F2FortiosLivePrereqInput } from "./f2-fortios-live-prerequisites.js";
import { bindingLabUnicoParaGate } from "./sc134-write-session.js";
import type {
  AutomationLabBinding,
  AutomationWriteSession,
} from "./write-session-shape.js";

/** Reexport — create/preflight e testes referenciam o alias WRITE catalogado. */
export { F2_FORTIOS_ALIAS_WRITE } from "./f2-fortios-prep.js";

function codigoPostgres(erro: unknown): string | undefined {
  if (erro && typeof erro === "object" && "code" in erro) {
    const code = (erro as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/**
 * F2 / SC-FTG-W — sessão escrita FortiOS address_object (server-side).
 *
 * Padrão T1265 / 0052, tabela e IDs **distintos** de SC-134 e F2 CML.
 * `lab_fortios_address_object` ou slug `lab-fortios-address-object` exige
 * linha ativa em `automation_f2_fortios_write_session`.
 *
 * B-044-F2: create exige `device_id`; match live é fail-closed (só UUID exato).
 * H-F2-M2: create revalida pré-conds factuais (PG/código) sem cofre/live;
 * nunca GO_REAL_SESSION implícito a partir de flags de UX.
 * Proibido: cookie, header livre, env como autorização; reutilizar
 * `automation_sc134_write_session` / sessão F2 CML.
 */

export const LAB_CLASS_FORTIOS_ADDRESS_OBJECT = "lab_fortios_address_object";

/**
 * Slugs HW appliance (≠ simulador). Reexport do catálogo prep.
 * Sessão F2 exige `lab_class=lab_fortios_address_object` no binding.
 */
export { F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS };

/** Janela máxima da sessão F2 Forti (2h). */
export const F2_FORTIOS_WRITE_SESSION_MAX_MS = 2 * 60 * 60 * 1000;

/** Alias em minutos (consumidores externos). */
export const F2_FORTIOS_SESSION_MAX_MINUTES =
  F2_FORTIOS_WRITE_SESSION_MAX_MS / 60_000;

/** Alias do shape compartilhado B-045c (tabela F2 Forti). */
export type F2FortiosWriteSession = AutomationWriteSession;

export type BindingLabF2Fortios = AutomationLabBinding;

/**
 * Gate por lab_class Forti address. Slug HW via
 * `alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug`.
 */
export function alvoRequerSessaoEscritaF2Fortios(
  binding: BindingLabF2Fortios | null | undefined,
): boolean {
  return binding?.lab_class === LAB_CLASS_FORTIOS_ADDRESS_OBJECT;
}

export function playbookRequerSessaoEscritaF2Fortios(
  slug: string | null | undefined,
): boolean {
  return (
    typeof slug === "string"
    && (F2_FORTIOS_ADDRESS_HW_PLAYBOOK_SLUGS as readonly string[]).includes(slug)
  );
}

/** lab_class Forti address **ou** slug playbook HW Forti address. */
export function alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug(
  binding: BindingLabF2Fortios | null | undefined,
  playbookSlug?: string | null,
): boolean {
  return (
    alvoRequerSessaoEscritaF2Fortios(binding)
    || playbookRequerSessaoEscritaF2Fortios(playbookSlug)
  );
}

/**
 * B-044-F2: fail-closed no caminho live — só casa `device_id` exato.
 * Sessões históricas com `device_id` nulo (pré-remediação) deixam de autorizar HW
 * sem reescrever linhas; listagem/auditoria preservam o histórico.
 */
export async function carregarSessaoEscritaF2FortiosAtiva(
  tx: postgres.TransactionSql,
  agora: Date = new Date(),
  deviceId?: string | null,
): Promise<F2FortiosWriteSession | null> {
  if (!deviceId) {
    return null;
  }
  const [row] = await tx<F2FortiosWriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_f2_fortios_write_session
     where status = 'ativa'
       and starts_at <= ${agora}
       and ends_at > ${agora}
       and device_id = ${deviceId}::uuid
     order by starts_at desc
     limit 1`;
  return row ?? null;
}

/**
 * Fail-closed no execute/rollback Forti address: sem sessão ativa → DomainError 409
 * `f2_fortios_sessao_obrigatoria`.
 */
export async function assertSessaoEscritaF2Fortios(
  tx: postgres.TransactionSql,
  opts: {
    binding: BindingLabF2Fortios | null;
    playbookSlug?: string | null;
    deviceId: string | null;
    agora?: Date;
  },
): Promise<F2FortiosWriteSession | null> {
  if (
    !alvoRequerSessaoEscritaF2FortiosPorBindingOuSlug(
      opts.binding,
      opts.playbookSlug ?? null,
    )
  ) {
    return null;
  }
  const sessao = await carregarSessaoEscritaF2FortiosAtiva(
    tx,
    opts.agora ?? new Date(),
    opts.deviceId,
  );
  if (!sessao) {
    throw new DomainError(409, "f2_fortios_sessao_obrigatoria");
  }
  return sessao;
}

export async function criarSessaoEscritaF2Fortios(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: {
    starts_at: Date;
    ends_at: Date;
    justification: string;
    backup_ref: string;
    /** B-044-F2: obrigatório — sessão sem device não libera execute HW. */
    device_id: string;
    /**
     * H-F2-M2: flags otimistas da UX (opcional). Nunca autorizam GO;
     * inconsistência com factual → DomainError fail-closed.
     */
    optimistic_live?: F2FortiosLivePrereqInput | null;
    /** Sempre rejeitado — create ≠ GO_REAL_SESSION. */
    claim_go_real_session?: boolean;
  },
  correlationId: string,
): Promise<F2FortiosWriteSession> {
  const justification = input.justification.trim();
  if (justification.length < 5) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const backupRef = input.backup_ref.trim();
  if (backupRef.length < 1) {
    throw new DomainError(400, "f2_fortios_backup_ref_obrigatorio");
  }
  if (!(input.ends_at > input.starts_at)) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const duracaoMs = input.ends_at.getTime() - input.starts_at.getTime();
  if (duracaoMs > F2_FORTIOS_WRITE_SESSION_MAX_MS) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (input.ends_at.getTime() <= Date.now()) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const deviceId = input.device_id?.trim() ?? "";
  if (!deviceId) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (!deviceIdEhUuidF2Fortios(deviceId)) {
    throw new DomainError(400, "requisicao_malformada");
  }

  // RLS esconde device e binding juntos. Sem este SELECT o preflight vê
  // binding vazio e responde 409 alvo_nao_laboratorio para UUID de outra
  // organização ou inexistente. O 404 tem de sair antes, sem insert.
  const [device] = await tx<{ id: string }[]>`
    select id
      from device
     where id = ${deviceId}::uuid
       and archived_at is null
     limit 1`;
  if (!device) throw new DomainError(404, "dispositivo_nao_encontrado");

  const binding = await bindingLabUnicoParaGate(tx, deviceId);

  // H-F2-M2: revalidar factual PG/código antes do INSERT (sem cofre/live).
  // Sem kv get / secret-bridge — só metadata (alias WRITE, bind rules, HW/hash).
  // Substitui o gate WRITE isolado; assert inclui F2_FORTIOS_ALIAS_WRITE + catálogo.
  // Fail-closed: f2_fortios_write_ausente / PRECHECK_* / PENDING_HW_* via preflight.
  const preflight: F2FortiosCreatePreflightSnapshot =
    await assertPrecondsFatuaisCreateF2Fortios(tx, deviceId, binding, {
      ...(input.optimistic_live !== undefined
        ? { optimisticLive: input.optimistic_live }
        : {}),
      ...(input.claim_go_real_session === true
        ? { claimGoRealSession: true }
        : {}),
    });

  const vencidas = await tx<{ id: string }[]>`
    update automation_f2_fortios_write_session
       set status = 'expirada'
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
       and ends_at <= now()
    returning id`;
  for (const vencida of vencidas) {
    await recordAudit(tx, escopo, {
      action: "automation.f2_fortios_write_session.expired",
      outcome: "sucesso",
      actorId,
      targetType: "automation_f2_fortios_write_session",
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
      from automation_f2_fortios_write_session
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
     limit 1`;
  if (ativa) throw new DomainError(409, "f2_fortios_sessao_ativa_existente");

  let row: F2FortiosWriteSession;
  try {
    // O 23505 no INSERT da transação externa fica em uncaughtError do
    // postgres.js. A rota devolve o 409 sem relançar, e o begin responde 500.
    // O savepoint isola a violação; o DomainError sai com a transação sã.
    const [inserida] = await tx.savepoint((sp) => sp<F2FortiosWriteSession[]>`
      insert into automation_f2_fortios_write_session
        (org_id, environment_id, starts_at, ends_at, status, authorized_by,
         justification, backup_ref, device_id)
      values
        (${escopo.orgId}, ${escopo.environmentId}, ${input.starts_at}, ${input.ends_at},
         'ativa', ${actorId}, ${justification},
         ${backupRef}, ${deviceId})
      returning id, starts_at, ends_at, status, authorized_by, justification,
                backup_ref, device_id, created_at, revoked_at, revoked_by`);
    if (!inserida) throw new Error("sessão F2 FortiOS não persistida");
    row = inserida;
  } catch (erro) {
    if (codigoPostgres(erro) === "23505") {
      throw new DomainError(409, "f2_fortios_sessao_ativa_existente");
    }
    if (codigoPostgres(erro) === "23503") {
      throw new DomainError(404, "dispositivo_nao_encontrado");
    }
    throw erro;
  }

  await recordAudit(tx, escopo, {
    action: "automation.f2_fortios_write_session.created",
    outcome: "sucesso",
    actorId,
    targetType: "automation_f2_fortios_write_session",
    targetId: row.id,
    params: {
      session_id: row.id,
      starts_at: row.starts_at.toISOString(),
      ends_at: row.ends_at.toISOString(),
      device_id: row.device_id,
      backup_ref: row.backup_ref,
      correlation_id: correlationId,
      // Snapshot sanitizado — sem segredo; go_real_session sempre false.
      // `preflight_checks` como string[] (redact descarta objetos).
      preflight_verdict: preflight.verdict,
      preflight_go_real_session: preflight.go_real_session,
      preflight_checks: Object.entries(preflight.checks).map(
        ([k, v]) => `${k}=${v ? "ok" : "fail"}`,
      ),
      preflight_external_intact: [...preflight.external_intact],
    },
    correlationId,
  });

  return row;
}

export async function revogarSessaoEscritaF2Fortios(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  sessionId: string,
  correlationId: string,
): Promise<F2FortiosWriteSession> {
  const [row] = await tx<F2FortiosWriteSession[]>`
    update automation_f2_fortios_write_session
       set status = 'revogada',
           revoked_at = now(),
           revoked_by = ${actorId}
     where id = ${sessionId}
       and status = 'ativa'
    returning id, starts_at, ends_at, status, authorized_by, justification,
              backup_ref, device_id, created_at, revoked_at, revoked_by`;
  if (!row) throw new DomainError(404, "sessao_nao_encontrada");

  await recordAudit(tx, escopo, {
    action: "automation.f2_fortios_write_session.revoked",
    outcome: "sucesso",
    actorId,
    targetType: "automation_f2_fortios_write_session",
    targetId: row.id,
    params: {
      session_id: row.id,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return row;
}

export async function listarSessoesEscritaF2Fortios(
  tx: postgres.TransactionSql,
): Promise<{ items: F2FortiosWriteSession[] }> {
  const items = await tx<F2FortiosWriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_f2_fortios_write_session
     order by created_at desc
     limit 50`;
  return { items };
}
