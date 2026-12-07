import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { recordAudit } from "../audit/writer.js";
import type { Scope } from "../scope/context.js";
import {
  assertBaselineLabAntesSessao,
  type BaselineProbeResult,
} from "./sc134-lab-baseline.js";
import type { AutomationWriteSession } from "./write-session-shape.js";

/**
 * T1265 / ADR-0038 — sessão escrita SC-134 (server-side).
 *
 * Hardware RouterOS VLAN (`lab_routeros_vlan` com inventory ≠ simulador Compose)
 * exige linha ativa em `automation_sc134_write_session`. Simulador
 * `sim-routeros-vlan` e demais lab_class não exigem.
 *
 * B-044: create exige `device_id`; match live é fail-closed (só UUID exato).
 * Proibido: cookie, header livre, env como autorização.
 */

/** Host lógico do inventário Compose SC-133 — nunca RB5009. */
export const SIM_ROUTEROS_VLAN_INVENTORY = "sim-routeros-vlan";

function codigoPostgres(erro: unknown): string | undefined {
  if (erro && typeof erro === "object" && "code" in erro) {
    const code = (erro as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

/** Alias do shape compartilhado B-045c (tabela SC-134). */
export type Sc134WriteSession = AutomationWriteSession;

export function alvoRequerSessaoEscritaSc134(binding: {
  lab_class: string;
  inventory_name: string;
}): boolean {
  if (binding.lab_class !== "lab_routeros_vlan") return false;
  return binding.inventory_name.trim() !== SIM_ROUTEROS_VLAN_INVENTORY;
}

/**
 * B-044: fail-closed no caminho live — só casa `device_id` exato.
 * Sessões históricas com `device_id` nulo (pré-remediação) deixam de autorizar HW
 * sem reescrever linhas; listagem/auditoria preservam o histórico.
 */
export async function carregarSessaoEscritaAtiva(
  tx: postgres.TransactionSql,
  agora: Date = new Date(),
  deviceId?: string | null,
): Promise<Sc134WriteSession | null> {
  if (!deviceId) {
    return null;
  }
  const [row] = await tx<Sc134WriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_sc134_write_session
     where status = 'ativa'
       and starts_at <= ${agora}
       and ends_at > ${agora}
       and device_id = ${deviceId}::uuid
     order by starts_at desc
     limit 1`;
  return row ?? null;
}

/**
 * Fail-closed no execute/rollback HW: sem sessão ativa → DomainError 409.
 * Retorna a sessão quando OK (para derivar liveSession).
 */
export async function assertSessaoEscritaParaHw(
  tx: postgres.TransactionSql,
  binding: { lab_class: string; inventory_name: string },
  deviceId: string | null,
  agora: Date = new Date(),
): Promise<Sc134WriteSession | null> {
  if (!alvoRequerSessaoEscritaSc134(binding)) {
    return null;
  }
  const sessao = await carregarSessaoEscritaAtiva(tx, agora, deviceId);
  if (!sessao) {
    throw new DomainError(409, "sessao_escrita_nao_autorizada");
  }
  return sessao;
}

export type OpcoesCriarSessaoEscritaSc134 = {
  /** Probe RO bridge-lab/ether2 — obrigatório na rota quando device_id é HW (T1285). */
  baselineProbe?: () => Promise<BaselineProbeResult>;
};

export async function criarSessaoEscritaSc134(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  input: {
    starts_at: Date;
    ends_at: Date;
    justification: string;
    backup_ref?: string | null;
    /** B-044: obrigatório — sessão sem device não libera execute HW. */
    device_id: string;
  },
  correlationId: string,
  opcoes: OpcoesCriarSessaoEscritaSc134 = {},
): Promise<Sc134WriteSession> {
  const justification = input.justification.trim();
  if (justification.length < 5) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (!(input.ends_at > input.starts_at)) {
    throw new DomainError(400, "requisicao_malformada");
  }
  if (input.ends_at.getTime() <= Date.now()) {
    throw new DomainError(400, "requisicao_malformada");
  }
  const deviceId = input.device_id?.trim() ?? "";
  if (!deviceId) {
    throw new DomainError(400, "requisicao_malformada");
  }

  // RLS devolve vazio para device de outra org/ambiente ou UUID inexistente.
  // Sem este SELECT a FK aceita o id e o índice único da 0059 ocupa o slot
  // global; a vítima não vê a linha e não revoga.
  const [device] = await tx<{ id: string }[]>`
    select id
      from device
     where id = ${deviceId}::uuid
       and archived_at is null
     limit 1`;
  if (!device) throw new DomainError(404, "dispositivo_nao_encontrado");

  // UNIQUE (org, environment, device, lab_class) admite várias classes.
  // Mais de uma ativa não cria sessão: o índice ficaria ocupado e, depois
  // que a classe extra sai, a sessão autorizaria o execute.
  const binding = await bindingLabUnicoParaGate(tx, deviceId);
  if (binding && alvoRequerSessaoEscritaSc134(binding)) {
    if (!opcoes.baselineProbe) {
      throw new DomainError(409, "lab_baseline_ausente");
    }
    await assertBaselineLabAntesSessao({ baselineProbe: opcoes.baselineProbe });
  }

  const vencidas = await tx<{ id: string }[]>`
    update automation_sc134_write_session
       set status = 'expirada'
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
       and ends_at <= now()
    returning id`;
  for (const vencida of vencidas) {
    await recordAudit(tx, escopo, {
      action: "automation.sc134_write_session.expired",
      outcome: "sucesso",
      actorId,
      targetType: "automation_sc134_write_session",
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
      from automation_sc134_write_session
     where device_id = ${deviceId}::uuid
       and status = 'ativa'
     limit 1`;
  if (ativa) throw new DomainError(409, "sc134_sessao_ativa_existente");

  let row: Sc134WriteSession;
  try {
    // O 23505 no INSERT da transação externa fica em uncaughtError do
    // postgres.js. A rota devolve o 409 sem relançar, e o begin responde 500.
    // O savepoint isola a violação; o DomainError sai com a transação sã.
    const [inserida] = await tx.savepoint((sp) => sp<Sc134WriteSession[]>`
      insert into automation_sc134_write_session
        (org_id, environment_id, starts_at, ends_at, status, authorized_by,
         justification, backup_ref, device_id)
      values
        (${escopo.orgId}, ${escopo.environmentId}, ${input.starts_at}, ${input.ends_at},
         'ativa', ${actorId}, ${justification},
         ${input.backup_ref ?? null}, ${deviceId})
      returning id, starts_at, ends_at, status, authorized_by, justification,
                backup_ref, device_id, created_at, revoked_at, revoked_by`);
    if (!inserida) throw new Error("sessão SC-134 não persistida");
    row = inserida;
  } catch (erro) {
    if (codigoPostgres(erro) === "23505") {
      throw new DomainError(409, "sc134_sessao_ativa_existente");
    }
    if (codigoPostgres(erro) === "23503") {
      throw new DomainError(404, "dispositivo_nao_encontrado");
    }
    throw erro;
  }

  await recordAudit(tx, escopo, {
    action: "automation.sc134_write_session.created",
    outcome: "sucesso",
    actorId,
    targetType: "automation_sc134_write_session",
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

export async function revogarSessaoEscritaSc134(
  tx: postgres.TransactionSql,
  escopo: Scope,
  actorId: string,
  sessionId: string,
  correlationId: string,
): Promise<Sc134WriteSession> {
  const [row] = await tx<Sc134WriteSession[]>`
    update automation_sc134_write_session
       set status = 'revogada',
           revoked_at = now(),
           revoked_by = ${actorId}
     where id = ${sessionId}
       and status = 'ativa'
    returning id, starts_at, ends_at, status, authorized_by, justification,
              backup_ref, device_id, created_at, revoked_at, revoked_by`;
  if (!row) throw new DomainError(404, "sessao_nao_encontrada");

  await recordAudit(tx, escopo, {
    action: "automation.sc134_write_session.revoked",
    outcome: "sucesso",
    actorId,
    targetType: "automation_sc134_write_session",
    targetId: row.id,
    params: {
      session_id: row.id,
      correlation_id: correlationId,
    },
    correlationId,
  });

  return row;
}

export async function listarSessoesEscritaSc134(
  tx: postgres.TransactionSql,
): Promise<{ items: Sc134WriteSession[] }> {
  const items = await tx<Sc134WriteSession[]>`
    select id, starts_at, ends_at, status, authorized_by, justification,
           backup_ref, device_id, created_at, revoked_at, revoked_by
      from automation_sc134_write_session
     order by created_at desc
     limit 50`;
  return { items };
}

export type BindingLabAtivo = { lab_class: string; inventory_name: string };

export type BindingLabClassificado =
  | { status: "ausente" }
  | { status: "ambiguo" }
  | { status: "unico"; binding: BindingLabAtivo };

/**
 * Classes ativas do device. O teto fica acima de `LAB_CLASSES`: mais de uma
 * linha já é ambíguo, e o corte não esconde a segunda classe.
 */
export async function carregarBindingsLabAtivos(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<BindingLabAtivo[]> {
  return tx<BindingLabAtivo[]>`
    select lab_class, inventory_name
      from automation_inventory_binding
     where device_id = ${deviceId}
       and active = true
     limit 6`;
}

/** Mais de uma `lab_class` ativa no mesmo device não escolhe qual sessão vale. */
export function classificarBindingsLab(
  rows: readonly BindingLabAtivo[],
): BindingLabClassificado {
  if (rows.length > 1) return { status: "ambiguo" };
  const unico = rows[0];
  if (rows.length === 1 && unico) return { status: "unico", binding: unico };
  return { status: "ausente" };
}

export async function resolverBindingLabAtivo(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<BindingLabClassificado> {
  return classificarBindingsLab(await carregarBindingsLabAtivos(tx, deviceId));
}

/**
 * Create e bind de sessão: mais de uma classe ativa não escolhe qual vale.
 * O INSERT ocuparia o índice da sessão ativa e, depois que a classe extra
 * sai, autorizaria o execute.
 */
export async function bindingLabUnicoParaGate(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<BindingLabAtivo | null> {
  const classe = await resolverBindingLabAtivo(tx, deviceId);
  if (classe.status === "ambiguo") {
    throw new DomainError(409, "binding_lab_ambiguo");
  }
  return classe.status === "unico" ? classe.binding : null;
}

/**
 * Uma linha, sem ordem. Create/bind F2 usam isto e falham fechado se a classe
 * não for a esperada. Gates de launch usam `resolverBindingLabAtivo`.
 */
export async function carregarBindingLabAtivo(
  tx: postgres.TransactionSql,
  deviceId: string,
): Promise<BindingLabAtivo | null> {
  const [row] = await tx<BindingLabAtivo[]>`
    select lab_class, inventory_name
      from automation_inventory_binding
     where device_id = ${deviceId}
       and active = true
     limit 1`;
  return row ?? null;
}
