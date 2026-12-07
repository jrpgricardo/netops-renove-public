/**
 * ADR-0039 opção C — resolução server-side de `sod_policy`.
 * Cliente nunca define; fail-closed → `strict`.
 */
import type postgres from "postgres";
import { normalizarPlataformaRouterOs } from "./routeros-vlan-precheck.js";
import { resolverBindingLabAtivo } from "./sc134-write-session.js";
import type { PlanStructured, SodPolicy } from "./types.js";

export type { SodPolicy };

export function isSodPolicy(value: unknown): value is SodPolicy {
  return value === "lab_rbac" || value === "strict";
}

/** Par piloto RouterOS/VLAN tipado no plano (bridge-vlan). */
export function planoIndicaRouterOsVlan(
  platformId: string | null | undefined,
  plan: PlanStructured,
): boolean {
  if (normalizarPlataformaRouterOs(platformId ?? "") !== "routeros") return false;
  const { vlan_id, bridge } = plan.parameters;
  return typeof vlan_id === "number" && typeof bridge === "string" && bridge.length > 0;
}

/**
 * Override de instalação (`NETOPS_SOD_DEFAULT=lab_rbac|strict`).
 * Uso: instalação interna Renove com um único admin — aprovação e execução
 * ficam no código (RBAC + auditoria), sem depender de binding/evidência lab.
 * Ausente → resolução automática abaixo (fail-closed → `strict`).
 */
export function sodDefaultDaInstalacao(): SodPolicy | null {
  const v = (process.env.NETOPS_SOD_DEFAULT ?? "").trim().toLowerCase();
  if (v === "lab_rbac" || v === "strict") return v;
  return null;
}

/**
 * Ordem: override de instalação → binding RouterOS VLAN único → `strict`.
 * Mais de uma classe ativa é alvo ambíguo (0047): `strict`.
 */
export async function resolverSodPolicy(
  tx: postgres.TransactionSql,
  deviceId: string,
  plan: PlanStructured,
): Promise<SodPolicy> {
  const override = sodDefaultDaInstalacao();
  if (override) return override;

  const [device] = await tx<{ platform_id: string }[]>`
    select platform_id from device where id = ${deviceId} limit 1`;
  if (!device || !planoIndicaRouterOsVlan(device.platform_id, plan)) return "strict";

  const classe = await resolverBindingLabAtivo(tx, deviceId);
  if (classe.status !== "unico") return "strict";
  return classe.binding.lab_class === "lab_routeros_vlan" ? "lab_rbac" : "strict";
}

/** SoD de pessoas aplica-se somente sob `strict`. */
export function exigeSegregacaoPessoas(sodPolicy: SodPolicy): boolean {
  return sodPolicy === "strict";
}
