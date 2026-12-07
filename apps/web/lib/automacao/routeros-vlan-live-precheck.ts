/**
 * Tipos e gate para pré/pós-checagem **live** RouterOS VLAN (W4-C / D-C-05 A).
 * Worker: POST `/v3/routeros/vlan-live-precheck` · claim `device.validate` (GET-only).
 *
 * Default OFF (D-C-01 B): simulador permanece com pré-check estrutural até
 * SC-134 + `NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK=1` + sessão nomeada.
 * Nunca persiste bridge/port/VLAN no inventário do device.
 */

export const NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV = "NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK";

/** Sessão de escrita nomeada (gate SC-134) — flag explícita na sessão operador. */
export type RouterOsVlanLivePrecheckSession = {
  /** Ex.: confirmação PM da sessão SC-134 (escrita), distinta de SC-134-R. */
  sc134_write_authorized?: boolean;
};

export type RouterOsVlanLivePrecheckPhase = "pre" | "post";

/** Metadados sanitizados retornados pelo worker — sem segredo nem dump REST. */
export type LivePrecheckProbeSummary = {
  bridge: string;
  vlan_id: number;
  bridge_present?: boolean;
  vlan_entry_count?: number;
  host_identity_ok?: boolean;
};

export type LivePrecheckResult =
  | { ok: true; phase: RouterOsVlanLivePrecheckPhase; summary: LivePrecheckProbeSummary }
  | { ok: false; codigo: string };

/** Injeção de teste / wiring do cliente mTLS (secret-bridge + worker). */
export type LivePrecheckRunner = (entrada: {
  deviceId: string;
  phase: RouterOsVlanLivePrecheckPhase;
  params: Record<string, unknown>;
}) => Promise<LivePrecheckResult>;

export function livePrecheckEnvLigado(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  return env[NETOPS_ROUTEROS_VLAN_LIVE_PRECHECK_ENV] === "1";
}

/**
 * Live probe só quando env=1 **e** sessão SC-134 autorizada (D-C-01 B).
 * Falta de qualquer um → pré-check estrutural apenas (lab/simulador).
 */
export function livePrecheckAutorizado(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  sessao: RouterOsVlanLivePrecheckSession | null | undefined,
): boolean {
  return livePrecheckEnvLigado(env) && sessao?.sc134_write_authorized === true;
}
