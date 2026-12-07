import type postgres from "postgres";
import { DomainError } from "../api/session.js";
import { validarDestinoDeInstalacao } from "../devices/installation-allowlist.js";
import type { Scope } from "../scope/context.js";
import { checkPlaybookAlignment, type CheckAlignmentDeps } from "./alignment.js";
import { assertDeviceIsLab } from "./inventory-lab.js";
import { estadoGate, listarValidacoesPorPlano } from "../ops/batfish.js";
import {
  isRouterOsVlanCommand,
  validateRouterOsVlanPlanParameters,
} from "./routeros-vlan-precheck.js";
import {
  livePrecheckAutorizado,
  type LivePrecheckRunner,
  type RouterOsVlanLivePrecheckSession,
} from "./routeros-vlan-live-precheck.js";
import { checkVendorWriteAllowed } from "./vendor-limits.js";
import { assertRouterOsPlaybookSlugHomologado } from "./routeros-playbook-slugs.js";
import {
  isCmlIosxeVlanHwPlaybookSlug,
  assertCmlIosXePlaybookSlugHomologado,
} from "./cml-iosxe-playbook-slugs.js";
import { validateCmlIosXeVlanParams } from "./cml-iosxe-vlan-precheck.js";
import { avaliarFeatureSetCmlIosxeVlan } from "./cml-iosxe-feature-set.js";
import { validateF2FortiosAddressParams } from "./f2-fortios-address-precheck.js";
import { F2_FORTIOS_ALIAS_WRITE, F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT } from "./f2-fortios-prep.js";
import { playbookRequerSessaoEscritaF2Fortios } from "./f2-fortios-write-session.js";
import {
  F2_CML_IOSXE_ALIAS_RO,
  F2_CML_IOSXE_ALIAS_WRITE,
} from "./f2-cml-iosxe-write-binding.js";

/** Idade máxima do backup para pré-check (D-5-B-07) — 7 dias. */
export const BACKUP_MAX_AGE_HOURS = 168;

export type PrecheckOk = {
  ok: true;
  deviceId: string;
  credentialId: string;
  managementAddress: string;
  playbookId: string;
  precheckResult: Record<string, unknown>;
};

export type PrecheckFail = { ok: false; codigo: string };

/**
 * Contexto do Incremento 6 (T1035): ator/correlação para a auditoria do gate
 * de alinhamento AWX (`checkPlaybookAlignment`), e injeção de teste do
 * cliente AWX. Opcional e com padrão vazio — chamadas do Corte B que ainda
 * não passam `labCtx` continuam válidas: `actorId` ausente audita como
 * `system`, e sem `correlationId` a checagem usa o próprio `planId`.
 */
export type PrecheckLabContext = {
  actorId?: string | null;
  correlationId?: string;
  deps?: CheckAlignmentDeps;
  /** Gate SC-134 escrita — default ausente = live OFF (D-C-01 B). */
  liveSession?: RouterOsVlanLivePrecheckSession | null;
  /** Cliente live (mTLS+bridge); obrigatório se live autorizado. */
  livePrecheck?: LivePrecheckRunner;
  /** Só verdadeiro dentro do bind temporário já autorizado (execute/rollback). */
  cmlWriteTemporarioAutorizado?: boolean;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  /**
   * Rollback de compensação: não reaplicar o veredito Batfish do plano
   * original (que pode ter falhado e bloqueado a ida).
   */
  skipBatfishGate?: boolean;
};

type PlaybookRow = {
  id: string;
  active: boolean;
  command_class: string;
  homologation_status: string;
  lab_only: boolean;
  content_hash: string | null;
  slug: string | null;
};
type DeviceRow = {
  id: string;
  name: string;
  management_address: string | null;
  credential_id: string | null;
  platform_id: string;
  validation_state: string;
  archived_at: Date | null;
  tags: string[] | null;
};

/**
 * Backup recente: consulta `automation_device_backup_evidence` (migração 0041).
 * Ausência ou vencido → fail-closed `backup_ausente`.
 */
export async function temBackupRecente(
  tx: postgres.TransactionSql,
  deviceId: string,
  maxAgeHours: number = BACKUP_MAX_AGE_HOURS,
): Promise<boolean> {
  const [row] = await tx<{ captured_at: Date }[]>`
    select captured_at
      from automation_device_backup_evidence
     where device_id = ${deviceId}
       and captured_at > now() - (${maxAgeHours}::text || ' hours')::interval
     order by captured_at desc
     limit 1`;
  return Boolean(row);
}

export type AlvoDispositivo =
  | { status: "ausente" }
  | { status: "ambiguo" }
  | { status: "unico"; id: string };

/**
 * Plano sem conflito guarda só o target. Nome não é único (0026 uniqueia
 * endereço+porta). Gate, pré-check e rollback usam o mesmo predicado e
 * recusam quando há mais de um device ativo.
 */
export async function resolverAlvoDispositivo(
  tx: postgres.TransactionSql,
  planId: string,
  targetHint: string | null,
): Promise<AlvoDispositivo> {
  const viaConflict = await tx<{ id: string }[]>`
    select distinct d.id
      from automation_plan_conflict c
      join device d on d.id = c.device_id
     where c.plan_id = ${planId} and c.device_id is not null
     limit 2`;
  if (viaConflict.length > 1) return { status: "ambiguo" };
  if (viaConflict.length === 1 && viaConflict[0]) {
    return { status: "unico", id: viaConflict[0].id };
  }

  if (!targetHint) return { status: "ausente" };
  const viaAlvo = await tx<{ id: string }[]>`
    select id
      from device
     where archived_at is null
       and (name = ${targetHint} or management_address = ${targetHint})
     limit 2`;
  if (viaAlvo.length > 1) return { status: "ambiguo" };
  if (viaAlvo.length === 1 && viaAlvo[0]) return { status: "unico", id: viaAlvo[0].id };
  return { status: "ausente" };
}

async function resolverDispositivo(
  tx: postgres.TransactionSql,
  planId: string,
  targetHint: string | null,
): Promise<DeviceRow | "ambiguo" | null> {
  const alvo = await resolverAlvoDispositivo(tx, planId, targetHint);
  if (alvo.status === "ambiguo") return "ambiguo";
  if (alvo.status === "ausente") return null;
  const [device] = await tx<DeviceRow[]>`
    select id, name, management_address, credential_id, platform_id,
           validation_state, archived_at, tags
      from device
     where id = ${alvo.id}
     limit 1`;
  return device ?? null;
}

/**
 * D-5-B-07 A: playbook ativo + allowlist de instalação + backup recente.
 * Incremento 6 (T1035): + homologação/piloto + alvo de laboratório + gate
 * de alinhamento (drift), sempre DEPOIS das guardas do Corte B e ANTES de
 * qualquer chamada ao cliente AWX (FR-116, FR-117).
 */
export async function runPrecheck(
  tx: postgres.TransactionSql,
  escopo: Scope,
  planId: string,
  playbookId: string,
  planTarget: string | null,
  labCtx: PrecheckLabContext = {},
): Promise<PrecheckOk | PrecheckFail> {
  const [playbook] = await tx<PlaybookRow[]>`
    select id, active, command_class, homologation_status, lab_only, content_hash, slug
      from automation_playbook where id = ${playbookId}`;
  if (!playbook) return { ok: false, codigo: "playbook_nao_catalogado" };
  if (!playbook.active) return { ok: false, codigo: "playbook_inativo" };

  const device = await resolverDispositivo(tx, planId, planTarget);
  if (device === "ambiguo") {
    return { ok: false, codigo: "dispositivo_ambiguo" };
  }
  if (!device || device.archived_at) {
    return { ok: false, codigo: "dispositivo_nao_encontrado" };
  }
  if (device.validation_state !== "validated") {
    return { ok: false, codigo: "alvo_fora_da_faixa" };
  }
  if (!device.management_address) {
    return { ok: false, codigo: "alvo_fora_da_faixa" };
  }
  if (!device.credential_id) {
    return { ok: false, codigo: "credencial_ausente" };
  }

  const allow = validarDestinoDeInstalacao(device.management_address);
  if (!allow.ok) {
    return {
      ok: false,
      codigo: allow.motivo === "allowlist_vazia" ? "allowlist_vazia" : "alvo_fora_da_faixa",
    };
  }

  const backupOk = await temBackupRecente(tx, device.id);
  if (!backupOk) return { ok: false, codigo: "backup_ausente" };

  const vendorAllowed = await checkVendorWriteAllowed(
    tx,
    escopo,
    device.platform_id,
    playbook.command_class,
  );
  if (!vendorAllowed) return { ok: false, codigo: "limite_fornecedor" };

  // Incremento 0045 (ADR-0038): validação estrutural bridge-vlan.
  // Live GET (D-C-05 A) só com env+sessão SC-134; senão estrutural only (D-C-01 B).
  let routerosVlanOk: Record<string, unknown> | undefined;
  if (isRouterOsVlanCommand(playbook.command_class, device.platform_id)) {
    const slugGate = assertRouterOsPlaybookSlugHomologado(playbook.slug);
    if (!slugGate.ok) return { ok: false, codigo: slugGate.codigo };

    const [planRow] = await tx<{ plan_structured: { parameters?: Record<string, unknown> } }[]>`
      select plan_structured from automation_plan where id = ${planId}`;
    const params = planRow?.plan_structured?.parameters ?? {};
    const vlanCheck = validateRouterOsVlanPlanParameters(params);
    if (!vlanCheck.ok) return { ok: false, codigo: vlanCheck.codigo };

    const env = labCtx.env ?? process.env;
    if (livePrecheckAutorizado(env, labCtx.liveSession)) {
      if (!labCtx.livePrecheck) {
        return { ok: false, codigo: "routeros_acesso_admin_falhou" };
      }
      const live = await labCtx.livePrecheck({
        deviceId: device.id,
        phase: "pre",
        params: { ...vlanCheck.value },
      });
      if (!live.ok) return { ok: false, codigo: live.codigo };
      if (live.summary.host_identity_ok === false) {
        return { ok: false, codigo: "routeros_host_identity_divergente" };
      }
      routerosVlanOk = {
        routeros_vlan: "ok",
        live_precheck: "ok",
        vlan_id: vlanCheck.value.vlan_id,
        bridge: vlanCheck.value.bridge,
        state: vlanCheck.value.state,
        live_summary: live.summary,
      };
    } else {
      routerosVlanOk = {
        routeros_vlan: "ok",
        live_precheck: "skipped_until_sc134",
        vlan_id: vlanCheck.value.vlan_id,
        bridge: vlanCheck.value.bridge,
        state: vlanCheck.value.state,
      };
    }
  }

  // F2 CML IOS-XE HW: faixa 3100–3110 + slug homologado + WRITE + feature set.
  if (
    playbook.command_class === "vlan"
    && (device.platform_id === "ios-xe" || device.platform_id === "cisco_ios_xe")
    && isCmlIosxeVlanHwPlaybookSlug(playbook.slug)
  ) {
    const slugGate = assertCmlIosXePlaybookSlugHomologado(playbook.slug);
    if (!slugGate.ok) return { ok: false, codigo: slugGate.codigo };

    const [planCml] = await tx<{ plan_structured: { parameters?: Record<string, unknown> } }[]>`
      select plan_structured from automation_plan where id = ${planId}`;
    const paramsCml = planCml?.plan_structured?.parameters ?? {};
    const vlanCml = validateCmlIosXeVlanParams(paramsCml);
    if (!vlanCml.ok) return { ok: false, codigo: vlanCml.codigo };

    // Feature set antes da WRITE: IOL/unsupported/desconhecido → código canônico
    // mesmo com RO primary ou binding lab_cml_iosxe_vlan. Capable só por tag
    // humana comprovada — precheck não auto-tagueia.
    const [disc] = await tx<{ reported_model: string | null; os_version: string | null }[]>`
      select reported_model, os_version
        from discovery_result
       where device_id = ${device.id}
       order by collected_at desc
       limit 1`;
    const feature = avaliarFeatureSetCmlIosxeVlan({
      tags: device.tags,
      reportedModel: disc?.reported_model ?? null,
      osVersion: disc?.os_version ?? null,
    });
    if (!feature.ok) {
      return { ok: false, codigo: feature.codigo };
    }

    const [cred] = await tx<{ alias: string }[]>`
      select alias from credential where id = ${device.credential_id} limit 1`;
    const aliasCml = cred?.alias ?? "";
    if (labCtx.cmlWriteTemporarioAutorizado === true) {
      if (aliasCml !== F2_CML_IOSXE_ALIAS_WRITE) {
        return { ok: false, codigo: "credencial_write_ausente" };
      }
    } else if (aliasCml === F2_CML_IOSXE_ALIAS_WRITE) {
      return { ok: false, codigo: "cml_write_persistente_proibido" };
    } else if (aliasCml !== F2_CML_IOSXE_ALIAS_RO) {
      return { ok: false, codigo: "device_credencial_nao_e_ro" };
    }
  }

  // F2 Forti address_object: shape tipado (prefixo netops-lab-, sem policy/NAT/VDOM).
  // HW (slug *-hw): exige alias WRITE no device — paralelo CML; sim não exige.
  const isFortiAddressPlaybook =
    playbook.command_class === F2_FORTIOS_COMMAND_CLASS_ADDRESS_OBJECT
    || Boolean(playbook.slug?.includes("address-object"))
    || playbookRequerSessaoEscritaF2Fortios(playbook.slug);
  if (isFortiAddressPlaybook) {
    const [planForti] = await tx<{ plan_structured: { parameters?: Record<string, unknown> } }[]>`
      select plan_structured from automation_plan where id = ${planId}`;
    const paramsForti = planForti?.plan_structured?.parameters ?? {};
    const addrCheck = validateF2FortiosAddressParams(paramsForti);
    if (!addrCheck.ok) return { ok: false, codigo: addrCheck.codigo };

    if (playbookRequerSessaoEscritaF2Fortios(playbook.slug)) {
      const [credForti] = await tx<{ alias: string }[]>`
        select alias from credential where id = ${device.credential_id} limit 1`;
      if (!credForti || credForti.alias !== F2_FORTIOS_ALIAS_WRITE) {
        return { ok: false, codigo: "f2_fortios_write_ausente" };
      }
    }
  }

  // Homologação obrigatória. lab_only=true → inventário lab; lab_only=false →
  // equipamento real permitido (aprovação/SoD/pré-check/rollback/auditoria).
  if (playbook.homologation_status !== "homologado") {
    return { ok: false, codigo: "playbook_inativo" };
  }
  let labClass: string | null = null;
  if (playbook.lab_only) {
    const labAlvo = await assertDeviceIsLab(tx, device.id);
    if (!labAlvo.ok) return { ok: false, codigo: labAlvo.codigo };
    labClass = labAlvo.lab_class;
  }

  // Gate Batfish: workspace com block_on_critical + falha → bloqueia execução.
  // Rollback pula: o veredito da ida não pode impedir a compensação.
  if (!labCtx.skipBatfishGate) {
    const batfishGate = await avaliarGateBatfishDoPlano(tx, planId);
    if (batfishGate === "bloqueado") {
      return { ok: false, codigo: "batfish_bloqueio_critico" };
    }
    if (batfishGate === "indisponivel") {
      return { ok: false, codigo: "batfish_gate_indisponivel" };
    }
  }

  const alinhamento = await checkPlaybookAlignment(
    tx,
    escopo,
    playbook.id,
    labCtx.actorId ?? null,
    labCtx.correlationId ?? planId,
    labCtx.deps,
  );
  if (alinhamento.result === "awx_drift") {
    return { ok: false, codigo: "awx_drift" };
  }
  if (alinhamento.result === "motor_indisponivel") {
    return { ok: false, codigo: "motor_indisponivel" };
  }

  return {
    ok: true,
    deviceId: device.id,
    credentialId: device.credential_id,
    managementAddress: device.management_address,
    playbookId: playbook.id,
    precheckResult: {
      playbook: "ok",
      allowlist: "ok",
      backup: "ok",
      vendor_limit: "ok",
      device_id: device.id,
      lab_class: labClass,
      alignment: alinhamento.result,
      ...(routerosVlanOk ?? {}),
    },
  };
}

/**
 * Se o plano tem validação Batfish ligada a workspace com block_on_critical,
 * aplica o gate antes da execução. Sem workspace bloqueante → inativo.
 */
export async function avaliarGateBatfishDoPlano(
  tx: postgres.TransactionSql,
  planId: string,
): Promise<"inativo" | "indisponivel" | "bloqueado" | "liberado"> {
  const vals = await listarValidacoesPorPlano(tx, planId, 50);
  if (vals.length === 0) return "inativo";
  const wsIds = [...new Set(vals.map((v) => v.workspaceId))];
  const workspaces = await tx<{ id: string; block_on_critical: boolean }[]>`
    select id, block_on_critical from batfish_workspace
     where id = any(${wsIds}::uuid[])`;
  const bloqueia = new Map(workspaces.map((w) => [w.id, w.block_on_critical]));
  // Só workspaces com block_on_critical contam — um resultado recente em
  // workspace não-bloqueante não mascara falha crítica anterior.
  const relevantes = vals.filter((v) => bloqueia.get(v.workspaceId) === true);
  if (relevantes.length === 0) return "inativo";
  return estadoGate(true, relevantes[0]!);
}

export function precheckToDomainError(codigo: string): DomainError {
  const map: Record<string, number> = {
    playbook_nao_catalogado: 409,
    playbook_inativo: 409,
    dispositivo_nao_encontrado: 404,
    dispositivo_ambiguo: 409,
    binding_lab_ambiguo: 409,
    alvo_fora_da_faixa: 409,
    allowlist_vazia: 409,
    backup_ausente: 409,
    credencial_ausente: 409,
    limite_fornecedor: 409,
    // Incremento 6 / AWX Real (T1035).
    alvo_nao_laboratorio: 409,
    awx_drift: 409,
    motor_indisponivel: 409,
    fora_do_piloto: 422,
    batfish_bloqueio_critico: 409,
    batfish_gate_indisponivel: 409,
    // Incremento 0045 / ADR-0038 — pré-check estrutural RouterOS VLAN.
    parametro_invalido_lab_routeros_vlan: 422,
    routeros_vlan_id_invalido: 422,
    routeros_bridge_ausente: 409,
    routeros_interface_ausente: 409,
    interface_fora_da_bridge: 409,
    routeros_vlan_conflito: 409,
    nome_colisao: 409,
    bridge_vlan_ambigua: 409,
    routeros_acesso_admin_falhou: 409,
    routeros_host_identity_divergente: 409,
    pos_checagem_divergente_routeros_vlan: 409,
    // T1265 / ADR-0038 — HW RouterOS VLAN sem sessão SC-134.
    sessao_escrita_nao_autorizada: 409,
    lab_baseline_ausente: 409,
    rollback_automatico_hw_proibido: 409,
    // F2 CML IOS-XE — feature set / IOL sem VLAN L2.
    feature_set_nao_suporta_operacao: 409,
    parametro_invalido_lab_cml_iosxe_vlan: 422,
    credencial_write_ausente: 409,
    cml_write_persistente_proibido: 409,
    device_credencial_nao_e_ro: 422,
    // F2 Forti address_object (SC-FTG-W prep).
    parametro_invalido_lab_fortios_address: 422,
    f2_fortios_operacao_nao_permitida: 422,
    // H-F2-L1: paridade CML `credencial_write_ausente` (pré-condição / estado) → 409.
    // Create sessão e precheck compartilham o mesmo status (não 400).
    f2_fortios_write_ausente: 409,
    // H-F2-M2: pré-voo factual no create (sem cofre/live).
    PENDING_HW_HOMOLOGATION: 409,
    PRECHECK_PLAYBOOK_HASH_DIVERGE: 409,
    f2_fortios_go_implicito_proibido: 409,
  };
  return new DomainError(map[codigo] ?? 409, codigo);
}
