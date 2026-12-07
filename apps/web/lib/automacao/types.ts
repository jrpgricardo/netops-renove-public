/* v8 ignore start -- declarações de tipo sem runtime exercitável */
import type { Role } from "@netops/contracts";

export type PlanStatus =
  | "rascunho"
  | "aguardando_aprovacao"
  | "requer_revisao"
  | "aprovado"
  | "reprovado"
  | "expirado"
  | "cancelado"
  // Corte B — pós-aprovado (execução); `aprovado` deixa de ser terminal.
  | "em_execucao"
  | "executado"
  | "executado_parcial"
  | "falhou"
  | "pos_checagem_falhou"
  | "cancelado_execucao";

/**
 * Piloto D-5-B-06 — únicos vendors/classes permitidos. Incremento 0045
 * (ADR-0038 D-7-01) acrescenta `(routeros, vlan)` restrito a bancada lab
 * (`automation_inventory_binding.lab_class = lab_routeros_vlan`); produção
 * continua fora mesmo com allowlist.
 */
export const PILOT_VENDOR_CLASSES = [
  { vendor: "cisco_ios_xe", command_class: "vlan" },
  { vendor: "fortios", command_class: "firewall_policy" },
  { vendor: "fortios", command_class: "address_object" },
  { vendor: "routeros", command_class: "vlan" },
] as const;

export type PilotVendor = (typeof PILOT_VENDOR_CLASSES)[number]["vendor"];
export type PilotCommandClass = (typeof PILOT_VENDOR_CLASSES)[number]["command_class"];

export type RollbackMode = "automatico" | "humano";

export type ExecutionStatus =
  | "enfileirado"
  | "precheck"
  | "em_execucao"
  | "pos_checagem"
  | "sucesso"
  | "sucesso_parcial"
  | "falhou"
  | "pos_checagem_falhou"
  | "cancelado"
  | "rollback_pendente"
  | "rollback_em_execucao"
  | "rollback_concluido"
  | "rollback_falhou";

export type SafePlanParameters = {
  interface?: string;
  protocol?: "ssh" | "http" | "https" | "snmp";
  port?: number;
  direction?: "inbound" | "outbound";
  value?: string;
  // Incremento 0045 (ADR-0037) — modelo VLAN RouterOS via bridge VLAN
  // filtering (`/rest/interface/bridge/vlan`, contrato técnico bridge-vlan).
  // Não usar somente `/interface/vlan` neste piloto (ADR-0038 D-7-05 B).
  bridge?: string;
  vlan_id?: number;
  tagged?: string[];
  untagged?: string[];
  state?: "present" | "absent";
  /** RouterOS bridge-vlan e rótulos genéricos legados. */
  name?: string;
  /** CML IOS-XE VLAN (T1392) — nunca `name` em extra_vars AWX (reservado Ansible). */
  vlan_name?: string;
};

export type PlanStructured = {
  target: string;
  action: string;
  parameters: SafePlanParameters;
  impact_summary: string;
  estimated_risk: "low" | "medium" | "high" | "critical";
};

export type PlanConflict = {
  id?: string;
  device_id: string | null;
  description: string;
  severity: "warning" | "error";
  /** Código canônico (ex. bridge_vlan_ambigua); opcional — não persiste em coluna própria. */
  codigo?: string;
  detected_at?: Date;
};

/** ADR-0039 C — imutável; só o servidor define na criação. */
export type SodPolicy = "lab_rbac" | "strict";

export type AutomationPlan = {
  id: string;
  status: PlanStatus;
  intent_text: string;
  plan_structured: PlanStructured;
  impact_summary: Record<string, unknown> | null;
  conflict_count: number;
  has_blocking_conflicts: boolean;
  conflicts: PlanConflict[];
  created_by: string;
  approved_by: string | null;
  /** ADR-0039 C — leitura; cliente nunca envia. */
  sod_policy: SodPolicy;
  preview_hash: string;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type AutomationPrincipal = { userId: string; role: Role };

/**
 * Incremento 6 / AWX Real (laboratório) — D-6-01 A: só as classes abaixo são
 * alvo executável. Fora daqui é `alvo_nao_laboratorio`. Incremento 0045
 * (ADR-0037 D-7-02) acrescenta `lab_routeros_vlan` — bancada lab RouterOS
 * (RB5009), evidência principal do piloto (D-7-03 B); simulador RouterOS
 * VLAN write permanece opcional.
 */
export const LAB_CLASSES = [
  "simulador_iosxe_vlan",
  "simulador_fortios_policy",
  "lab_routeros_vlan",
  "lab_cml_iosxe_vlan",
  "lab_fortios_address_object",
] as const;
export type LabClass = (typeof LAB_CLASSES)[number];

/** Só `homologado` é executável (D-6-07 A); `rascunho`/`revogado` bloqueiam o launch. */
export type HomologationStatus = "rascunho" | "homologado" | "revogado";

/** Estado declarado do AWX de laboratório (`automation_awx_instance`, FR-110). */
export type AwxInstanceStatus = "declarada" | "saudavel" | "indisponivel" | "desalinhada";

/** Resultado do gate de drift (`automation_playbook_alignment`, FR-115). */
export type AlignmentResult = "alinhado" | "awx_drift" | "motor_indisponivel";
/* v8 ignore end */
