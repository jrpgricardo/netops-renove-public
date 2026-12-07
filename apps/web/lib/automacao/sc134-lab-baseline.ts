/**
 * T1285 · Pré-condição lab SC-134: `bridge-lab` com `ether2` tagged (RO).
 * Fail-closed — a plataforma **não** cria bridge/porta; ops provisionam offline.
 */

import { DomainError } from "../api/session.js";
import type {
  BridgeSnapshot,
  PortSnapshot,
} from "./routeros-vlan-inventory-eval.js";
import type { LivePrecheckProbeSummary } from "./routeros-vlan-live-precheck.js";
import type { RouterOsBridgeVlanParams } from "./routeros-vlan-precheck.js";

export const SC134_LAB_BRIDGE = "bridge-lab";
export const SC134_LAB_TAGGED_PORTS = ["ether2"] as const;

/** Parâmetros homologados para probe RO pré-sessão (vlan probe idempotente).
 * `state: present` exige `name`: o parser recusa o objeto antes de qualquer GET.
 */
export const SC134_LAB_BASELINE_PROBE_PARAMS: RouterOsBridgeVlanParams = {
  bridge: SC134_LAB_BRIDGE,
  tagged: [...SC134_LAB_TAGGED_PORTS],
  untagged: [],
  vlan_id: 3000,
  state: "present",
  name: "sc134-lab-baseline",
};

export type BaselineProbeResult = { ok: true } | { ok: false; codigo: string };

function bridgePresente(bridges: BridgeSnapshot[]): boolean {
  return bridges.some((b) => {
    const n = (b.name ?? b.bridge ?? "").trim();
    return n === SC134_LAB_BRIDGE;
  });
}

function ether2NaBridge(ports: PortSnapshot[]): boolean {
  return ports.some(
    (p) =>
      (p.bridge ?? "").trim() === SC134_LAB_BRIDGE
      && (p.interface ?? "").trim() === "ether2",
  );
}

/**
 * Avalia snapshot GET bridge/port (sem VLAN). Reutiliza códigos canônicos RouterOS.
 */
export function avaliarBaselineLabSc134(
  entrada: { bridges: BridgeSnapshot[]; ports: PortSnapshot[] },
): BaselineProbeResult {
  if (!bridgePresente(entrada.bridges)) {
    return { ok: false, codigo: "routeros_bridge_ausente" };
  }
  if (!ether2NaBridge(entrada.ports)) {
    const emOutra = entrada.ports.some((p) => (p.interface ?? "").trim() === "ether2");
    return {
      ok: false,
      codigo: emOutra ? "interface_fora_da_bridge" : "routeros_interface_ausente",
    };
  }
  return { ok: true };
}

/** Summary live só cobre presença da bridge — portas exigem inventário completo. */
export function assertBaselinePresenteNoInventario(
  bridges: BridgeSnapshot[],
  ports: PortSnapshot[],
): BaselineProbeResult {
  return avaliarBaselineLabSc134({ bridges, ports });
}

export function assertBaselinePresenteNoSummary(
  summary: LivePrecheckProbeSummary,
): BaselineProbeResult {
  if (summary.bridge !== SC134_LAB_BRIDGE) {
    return { ok: false, codigo: "lab_baseline_ausente" };
  }
  if (summary.bridge_present === false) {
    return { ok: false, codigo: "routeros_bridge_ausente" };
  }
  return { ok: true };
}

/** Params do plano/probe devem bater com baseline homologado (estrutural). */
export function assertBaselineLabParamsHomologados(
  params: Partial<RouterOsBridgeVlanParams>,
): BaselineProbeResult {
  if (params.bridge !== SC134_LAB_BRIDGE) {
    return { ok: false, codigo: "lab_baseline_ausente" };
  }
  const tagged = params.tagged ?? [];
  for (const port of SC134_LAB_TAGGED_PORTS) {
    if (!tagged.includes(port)) {
      return { ok: false, codigo: "lab_baseline_ausente" };
    }
  }
  return { ok: true };
}

export async function assertBaselineLabAntesSessao(deps: {
  baselineProbe?: () => Promise<BaselineProbeResult>;
}): Promise<void> {
  if (!deps.baselineProbe) return;
  const result = await deps.baselineProbe();
  if (!result.ok) {
    throw new DomainError(409, result.codigo);
  }
}
