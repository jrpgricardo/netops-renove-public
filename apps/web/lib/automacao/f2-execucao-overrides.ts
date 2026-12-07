/**
 * Recusa overrides do pedido de execução que furam pin, TLS ou ownership.
 * Não lê cofre. O fingerprint, quando comparado, não volta na razão.
 */

import { isCmlIosxeVlanHwPlaybookSlug } from "./cml-iosxe-playbook-slugs.js";
import { playbookRequerSessaoEscritaF2Fortios } from "./f2-fortios-write-session.js";

export const MOTIVOS_OVERRIDE_EXECUCAO = [
  "fortios_tls_validate_desligado",
  "correlation_id_cliente",
  "type_nao_ipmask",
  "ssh_known_host_divergente",
] as const;

export type MotivoOverrideExecucao = (typeof MOTIVOS_OVERRIDE_EXECUCAO)[number];

function pinNoTexto(entry: string, fingerprint: string): boolean {
  const fp = fingerprint.replace(/:/g, "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fp)) return false;
  return entry.replace(/:/g, "").toLowerCase().includes(fp);
}

/** Presente e diferente do booleano true: Ansible trata "false"/"no"/"off"/"0" como falso. */
function tlsFortiExplicitoNaoLigado(params: Record<string, unknown> | null | undefined): boolean {
  if (!params || !("fortios_tls_validate" in params)) return false;
  return params.fortios_tls_validate !== true;
}

/**
 * Null se o pedido não tenta contornar o plano.
 * `ssh_known_host_entry` só passa quando o texto contém o pin já gravado no device.
 * `fortios_tls_validate` só pode faltar ou ser o booleano true — no pedido ou no plano.
 */
export function motivoOverridePedidoExecucao(input: {
  slug: string | null | undefined;
  parameters?: Record<string, unknown> | null;
  planParameters?: Record<string, unknown> | null;
  knownHostFingerprint?: string | null;
}): MotivoOverrideExecucao | null {
  const params = input.parameters ?? null;
  const plano = input.planParameters ?? null;
  if (!params && !plano) return null;
  const fortios = playbookRequerSessaoEscritaF2Fortios(input.slug);
  const cml = isCmlIosxeVlanHwPlaybookSlug(input.slug);
  if (!fortios && !cml) return null;

  if (params && "correlation_id" in params) return "correlation_id_cliente";
  if (fortios && (tlsFortiExplicitoNaoLigado(params) || tlsFortiExplicitoNaoLigado(plano))) {
    return "fortios_tls_validate_desligado";
  }
  if (fortios && params && "type" in params && params.type !== "ipmask") {
    return "type_nao_ipmask";
  }
  if (params && "ssh_known_host_entry" in params) {
    const entry = params.ssh_known_host_entry;
    if (typeof entry !== "string" || !pinNoTexto(entry, input.knownHostFingerprint ?? "")) {
      return "ssh_known_host_divergente";
    }
  }
  return null;
}

/**
 * Rollback CML não recebe o pin no POST. Só reutiliza a linha gravada na ida
 * se ela ainda contém o fingerprint atual do device.
 */
export function pinSshParaRollbackCml(input: {
  exige: boolean;
  entradaGravada: string | null | undefined;
  knownHostFingerprint: string | null | undefined;
}): { status: "nao_aplica" } | { status: "ok"; entry: string } | { status: "ausente" } {
  if (!input.exige) return { status: "nao_aplica" };
  const entry = input.entradaGravada ?? "";
  if (!pinNoTexto(entry, input.knownHostFingerprint ?? "")) return { status: "ausente" };
  return { status: "ok", entry };
}

/**
 * O pré-check e a aprovação olham só o plano. O corpo do POST não pode
 * reescrever vlan, portas, state, nome ou subnet no extra_vars do job.
 * Só entram o pin SSH já conferido no slug CML e `fortios_tls_validate: true`
 * no slug Forti HW — o guarda recusa o resto desses campos antes daqui.
 */
export function parametrosEfetivosDeLaunch(input: {
  slug: string | null | undefined;
  planParameters: Record<string, unknown>;
  pedido?: Record<string, unknown> | null | undefined;
}): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input.planParameters };
  const pedido = input.pedido;
  if (!pedido) return out;
  if (
    isCmlIosxeVlanHwPlaybookSlug(input.slug)
    && typeof pedido.ssh_known_host_entry === "string"
  ) {
    out.ssh_known_host_entry = pedido.ssh_known_host_entry;
  }
  if (
    playbookRequerSessaoEscritaF2Fortios(input.slug)
    && pedido.fortios_tls_validate === true
  ) {
    out.fortios_tls_validate = true;
  }
  return out;
}
