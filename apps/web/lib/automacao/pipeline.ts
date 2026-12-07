import { createHash } from "node:crypto";
import type postgres from "postgres";
import { matchCmlIosXeVlanIntent } from "./cml-iosxe-vlan-intent-match.js";
import { matchRouterOsVlanIntent } from "./routeros-vlan-intent-match.js";
import type { PlanConflict, PlanStructured, SafePlanParameters } from "./types.js";

type DeviceContext = {
  id: string;
  name: string;
  management_address: string | null;
  validation_state: string | null;
  archived_at?: Date | null;
  platform_id?: string | null;
};

export type PipelineResult = {
  plan: PlanStructured;
  conflicts: PlanConflict[];
  impact: Record<string, unknown>;
  preview: { op: "add" | "remove" | "context"; description: string }[];
  previewHash: string;
};

const SECRET_WORDS = /\b(password|senha|token|secret|credential|certificado|private[_ -]?key)\b/i;

function riskFor(device: DeviceContext): PlanStructured["estimated_risk"] {
  if (device.validation_state === "failed" || device.validation_state === "unreachable") return "high";
  return "medium";
}

export function buildPreview(plan: PlanStructured): PipelineResult["preview"] {
  return [
    { op: "context", description: `Alvo operacional: ${plan.target}` },
    { op: "add", description: plan.action },
    { op: "context", description: `Impacto estimado: ${plan.impact_summary}` },
  ];
}

export function hashPreview(preview: PipelineResult["preview"]): string {
  return createHash("sha256")
    .update(JSON.stringify(preview))
    .digest("hex");
}

function applyRouterOsVlanMatching(
  intent: string,
  device: DeviceContext,
  conflicts: PlanConflict[],
): SafePlanParameters {
  const match = matchRouterOsVlanIntent(intent, device.platform_id);
  if (match.status === "not_applicable") return {};
  if (match.status === "fail") {
    conflicts.push({
      device_id: device.id,
      severity: "error",
      description: match.description,
      codigo: match.codigo,
    });
    return {};
  }
  const { bridge, vlan_id, tagged, untagged, state, name } = match.params;
  const parameters: SafePlanParameters = {
    bridge,
    vlan_id,
    tagged: tagged ?? [],
    untagged: untagged ?? [],
    state,
  };
  if (name !== undefined) parameters.name = name;
  return parameters;
}

export function generateMockPlan(intent: string, device: DeviceContext): PipelineResult {
  const normalized = intent.trim();
  const conflicts: PlanConflict[] = [];
  if (SECRET_WORDS.test(normalized)) {
    conflicts.push({
      device_id: device.id,
      severity: "error",
      description: "A intenção menciona material sensível; remova valores de segredo e reenvie.",
    });
  }
  if (device.archived_at) {
    conflicts.push({
      device_id: device.id,
      severity: "error",
      description: "O dispositivo alvo está arquivado e não aceita proposta operacional.",
    });
  }
  if (!device.management_address) {
    conflicts.push({
      device_id: device.id,
      severity: "warning",
      description: "O dispositivo não possui endereço de gerenciamento confirmado.",
    });
  }

  let parameters = applyRouterOsVlanMatching(normalized, device, conflicts);
  if (Object.keys(parameters).length === 0) {
    const cml = matchCmlIosXeVlanIntent(normalized, device.platform_id);
    if (cml.status === "fail") {
      conflicts.push({
        device_id: device.id,
        severity: "error",
        description: cml.description,
        codigo: cml.codigo,
      });
    } else if (cml.status === "ok") {
      parameters = { ...cml.params };
    }
  }
  const hasBridgeVlan =
    typeof parameters.vlan_id === "number" && typeof parameters.bridge === "string";
  const hasCmlVlan =
    typeof parameters.vlan_id === "number" &&
    typeof parameters.bridge !== "string" &&
    (parameters.state === "present" || parameters.state === "absent");
  const action = hasBridgeVlan
    ? `Propor bridge-vlan ${parameters.state ?? "present"} vlan_id=${parameters.vlan_id} bridge=${parameters.bridge}`
    : hasCmlVlan
      ? `Propor CML IOS-XE vlan ${parameters.state} vlan_id=${parameters.vlan_id}`
      : `Propor: ${normalized}`;

  const plan: PlanStructured = {
    target: device.name || device.id,
    action,
    parameters,
    impact_summary: "Alteração proposta somente para revisão humana; nenhuma escrita será executada.",
    estimated_risk: riskFor(device),
  };
  const preview = buildPreview(plan);
  return {
    plan,
    conflicts,
    impact: {
      target: device.name || device.id,
      risk: plan.estimated_risk,
      execution: "não executado",
      conflict_count: conflicts.length,
    },
    preview,
    previewHash: hashPreview(preview),
  };
}

export async function generatePlan(
  tx: postgres.TransactionSql,
  deviceId: string,
  intent: string,
): Promise<PipelineResult | null> {
  const [device] = await tx<DeviceContext[]>`
    select id, name, management_address, validation_state, archived_at, platform_id
      from device
     where id = ${deviceId}
  `;
  return device ? generateMockPlan(intent, device) : null;
}
