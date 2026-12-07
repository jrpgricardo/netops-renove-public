/**
 * Mapeamento fabricante Nautobot → catálogo NetOps (Inc 3A).
 * Heurística mínima — sem inferência de topologia.
 */

/** Porta HTTPS REST padrão RouterOS; sobrescreve via NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT. */
export const ROUTEROS_HTTPS_DEFAULT_PORT = 443;

export function portaPadraoHttpsRouterOs(
  env: Partial<Record<string, string>> = process.env,
): number {
  const raw = (env.NETOPS_ROUTEROS_HTTPS_DEFAULT_PORT ?? "").trim();
  if (raw) {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  }
  return ROUTEROS_HTTPS_DEFAULT_PORT;
}

export function mapearVendorPlataforma(
  manufacturer: string | null,
  model: string | null,
): { vendorId: string; platformId: string } | null {
  const fab = (manufacturer ?? "").toLowerCase();
  const mod = (model ?? "").toLowerCase();

  if (fab.includes("cisco") || mod.includes("ios")) {
    return { vendorId: "cisco", platformId: "ios-xe" };
  }
  if (fab.includes("fortinet") || mod.includes("fortios")) {
    return { vendorId: "fortinet", platformId: "fortios" };
  }
  if (fab.includes("juniper") || mod.includes("junos")) {
    return { vendorId: "juniper", platformId: "junos" };
  }
  if (fab.includes("mikrotik") || mod.includes("routeros")) {
    return { vendorId: "mikrotik", platformId: "routeros" };
  }
  return null;
}

export function portaPadrao(
  platformId: string,
  env: Partial<Record<string, string>> = process.env,
): number {
  if (platformId === "fortios") return 443;
  if (platformId === "cml") return 443;
  if (platformId === "routeros") return portaPadraoHttpsRouterOs(env);
  return 22;
}
