/**
 * Avaliação fail-closed de snapshots GET bridge/port/vlan (espelho do worker).
 * Sem I/O — usada em unit tests e pós-check a partir de resultados já coletados.
 * Persistência de inventário proibida (D-C-05 A).
 */

import type { RouterOsBridgeVlanParams } from "./routeros-vlan-precheck.js";
import type {
  LivePrecheckResult,
  RouterOsVlanLivePrecheckPhase,
} from "./routeros-vlan-live-precheck.js";

export type BridgeSnapshot = { name?: string; bridge?: string };
export type PortSnapshot = { interface?: string; bridge?: string };
export type VlanSnapshot = {
  bridge?: string;
  "vlan-ids"?: string | number;
  vlan_ids?: string | number;
  vlan_id?: number;
  tagged?: string[] | string;
  untagged?: string[] | string;
  comment?: string;
  name?: string;
};

function nomeBridge(item: BridgeSnapshot): string | null {
  const n = item.name ?? item.bridge;
  return typeof n === "string" && n.trim() ? n.trim() : null;
}

function vlanIdDe(item: VlanSnapshot): number | null {
  const raw = item["vlan-ids"] ?? item.vlan_ids ?? item.vlan_id;
  if (raw === undefined || raw === null) return null;
  const n = Number(String(raw).trim());
  return Number.isInteger(n) ? n : null;
}

function listaIfaces(valor: string[] | string | undefined): string[] {
  if (valor === undefined || valor === null) return [];
  if (typeof valor === "string") {
    return valor.split(",").map((s) => s.trim()).filter(Boolean);
  }
  if (Array.isArray(valor)) {
    return valor.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  }
  return [];
}

function setsIguais(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const x of sa) {
    if (!sb.has(x)) return false;
  }
  return true;
}

/**
 * Avalia inventário transitório. Nunca grava em device/discovery.
 */
export function avaliarInventarioRouterOsVlan(
  bridges: BridgeSnapshot[],
  ports: PortSnapshot[],
  vlans: VlanSnapshot[],
  params: RouterOsBridgeVlanParams,
  phase: RouterOsVlanLivePrecheckPhase,
): LivePrecheckResult {
  const summary = {
    bridge: params.bridge,
    vlan_id: params.vlan_id,
    bridge_present: false,
    vlan_entry_count: 0,
  };

  const bridgeOk = bridges.some((b) => nomeBridge(b) === params.bridge);
  summary.bridge_present = bridgeOk;
  if (!bridgeOk) {
    return { ok: false, codigo: "routeros_bridge_ausente" };
  }

  const portsNaBridge = new Set(
    ports
      .filter((p) => (p.bridge ?? "").trim() === params.bridge && (p.interface ?? "").trim())
      .map((p) => (p.interface ?? "").trim()),
  );

  const tagged = params.tagged ?? [];
  const untagged = params.untagged ?? [];
  for (const iface of [...tagged, ...untagged]) {
    if (!portsNaBridge.has(iface)) {
      const emOutra = ports.some(
        (p) => (p.interface ?? "").trim() === iface && (p.bridge ?? "").trim() !== params.bridge,
      );
      return {
        ok: false,
        codigo: emOutra ? "interface_fora_da_bridge" : "routeros_interface_ausente",
      };
    }
  }

  const matches = vlans.filter(
    (v) => (v.bridge ?? "").trim() === params.bridge && vlanIdDe(v) === params.vlan_id,
  );
  summary.vlan_entry_count = matches.length;

  if (matches.length > 1) {
    return { ok: false, codigo: "bridge_vlan_ambigua" };
  }

  if (phase === "post") {
    if (params.state === "present") {
      if (matches.length !== 1) {
        return { ok: false, codigo: "pos_checagem_divergente_routeros_vlan" };
      }
      const atual = matches[0]!;
      if (!setsIguais(listaIfaces(atual.tagged), tagged)) {
        return { ok: false, codigo: "pos_checagem_divergente_routeros_vlan" };
      }
      if (!setsIguais(listaIfaces(atual.untagged), untagged)) {
        return { ok: false, codigo: "pos_checagem_divergente_routeros_vlan" };
      }
      return { ok: true, phase, summary };
    }
    if (matches.length !== 0) {
      return { ok: false, codigo: "pos_checagem_divergente_routeros_vlan" };
    }
    return { ok: true, phase, summary };
  }

  // pre
  if (params.state === "present") {
    if (params.name) {
      for (const v of vlans) {
        if ((v.bridge ?? "").trim() !== params.bridge) continue;
        if (vlanIdDe(v) === params.vlan_id) continue;
        const comment = v.comment ?? "";
        const nome = v.name ?? "";
        if (comment === params.name || nome === params.name) {
          return { ok: false, codigo: "nome_colisao" };
        }
      }
    }
    if (matches.length === 0) {
      return { ok: true, phase, summary };
    }
    const atual = matches[0]!;
    if (
      setsIguais(listaIfaces(atual.tagged), tagged)
      && setsIguais(listaIfaces(atual.untagged), untagged)
    ) {
      return { ok: true, phase, summary };
    }
    return { ok: false, codigo: "routeros_vlan_conflito" };
  }

  // absent pre
  if (matches.length === 0) {
    return { ok: true, phase, summary };
  }
  const atual = matches[0]!;
  const existentes = new Set([
    ...listaIfaces(atual.tagged),
    ...listaIfaces(atual.untagged),
  ]);
  const pedidos = new Set([...tagged, ...untagged]);
  if (pedidos.size > 0) {
    for (const p of pedidos) {
      if (!existentes.has(p)) {
        return { ok: false, codigo: "routeros_vlan_conflito" };
      }
    }
    for (const e of existentes) {
      if (!pedidos.has(e)) {
        return { ok: false, codigo: "routeros_vlan_conflito" };
      }
    }
  }
  return { ok: true, phase, summary };
}
