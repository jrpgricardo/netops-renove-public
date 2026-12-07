"use client";

import { useState } from "react";
import { capacidadePorPlataforma } from "@/lib/devices/napalm-capacidade.js";

export type InterfaceNapalmUi = {
  name: string;
  isUp: boolean | null;
  isEnabled: boolean | null;
  description: string | null;
  speed: number | null;
  mtu: number | null;
  macAddress: string | null;
};

export type InterfacesNapalmUi = {
  outcome: "sucesso" | "falha";
  source: "get_interfaces";
  interfaces: InterfaceNapalmUi[];
  sanitizedError: string | null;
  collectedAt: string;
};

export type FatosNapalmUi = {
  outcome: "sucesso" | "falha";
  hostname: string | null;
  vendor: string | null;
  model: string | null;
  osVersion: string | null;
  serialNumber: string | null;
  uptimeSeconds: number | null;
  interfaceNames: string[];
  sanitizedError: string | null;
  collectedAt: string;
};

export type RotaNapalmUi = {
  outcome: string;
  source: "get_route_to";
  collectedAt: string;
  sanitizedError: string | null;
  destination: string | null;
  nextHop: string | null;
};

export type VizinhoNapalmUi = {
  outcome: string;
  source: "get_bgp_neighbors";
  collectedAt: string;
  sanitizedError: string | null;
  peer: string | null;
};

export function NapalmFactsPainel({
  deviceId,
  platformId,
  podeValidar,
  inicial = null,
  interfacesIniciais = null,
  rotaInicial = null,
  vizinhoInicial = null,
}: {
  deviceId: string;
  platformId: string;
  podeValidar: boolean;
  inicial?: FatosNapalmUi | null;
  interfacesIniciais?: InterfacesNapalmUi | null;
  rotaInicial?: RotaNapalmUi | null;
  vizinhoInicial?: VizinhoNapalmUi | null;
}) {
  const capacidades = capacidadePorPlataforma(platformId);
  const pode = (getter: string) =>
    capacidades.suportada && capacidades.getters.some((g) => g.getter === getter && g.disponivel);
  const [fatos, setFatos] = useState<FatosNapalmUi | null>(inicial);
  const [interfaces, setInterfaces] = useState<InterfacesNapalmUi | null>(interfacesIniciais);
  const [rota, setRota] = useState<RotaNapalmUi | null>(rotaInicial);
  const [vizinho, setVizinho] = useState<VizinhoNapalmUi | null>(vizinhoInicial);
  const [prefixo, setPrefixo] = useState("10.0.0.0/24");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function coletar() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/devices/${deviceId}/napalm-facts`, { method: "POST" });
      const json = (await resposta.json()) as { fatos?: FatosNapalmUi; erro?: string };
      if (!resposta.ok || !json.fatos) {
        setErro(json.erro ?? "coleta_indisponivel");
        return;
      }
      setFatos(json.fatos);
    } catch {
      setErro("coleta_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  async function coletarInterfaces() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/devices/${deviceId}/napalm-interfaces`, { method: "POST" });
      const json = (await resposta.json()) as { interfaces?: InterfacesNapalmUi; erro?: string };
      if (!resposta.ok || !json.interfaces) {
        setErro(json.erro ?? "coleta_indisponivel");
        return;
      }
      setInterfaces(json.interfaces);
    } catch {
      setErro("coleta_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  async function coletarRotas() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/devices/${deviceId}/napalm-routes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prefixo }),
      });
      const json = (await resposta.json()) as {
        rotas?: { outcome: string; source: "get_route_to"; collectedAt: string; sanitizedError: string | null; routes: { destination?: string; next_hop?: string }[] };
        erro?: string;
      };
      const primeira = json.rotas?.routes[0];
      if (!resposta.ok || !json.rotas) {
        setErro(json.erro ?? "coleta_indisponivel");
        return;
      }
      setRota({
        outcome: json.rotas.outcome,
        source: "get_route_to",
        collectedAt: json.rotas.collectedAt,
        sanitizedError: json.rotas.sanitizedError,
        destination: primeira?.destination ?? null,
        nextHop: primeira?.next_hop ?? null,
      });
    } catch {
      setErro("coleta_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  async function coletarVizinhos() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/devices/${deviceId}/napalm-neighbors`, { method: "POST" });
      const json = (await resposta.json()) as {
        vizinhos?: { outcome: string; source: "get_bgp_neighbors"; collectedAt: string; sanitizedError: string | null; neighbors: { peer?: string }[] };
        erro?: string;
      };
      if (!resposta.ok || !json.vizinhos) {
        setErro(json.erro ?? "coleta_indisponivel");
        return;
      }
      setVizinho({
        outcome: json.vizinhos.outcome,
        source: "get_bgp_neighbors",
        collectedAt: json.vizinhos.collectedAt,
        sanitizedError: json.vizinhos.sanitizedError,
        peer: json.vizinhos.neighbors[0]?.peer ?? null,
      });
    } catch {
      setErro("coleta_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section aria-label="Fatos NAPALM" className="netops-card mt-3">
      <h3 className="text-sm font-medium text-[var(--netops-text)]">Coleta NAPALM get_facts</h3>
      <p className="mt-1 text-sm text-[var(--netops-muted)]">
        Não substitui a descoberta por fabricante. A lista mostra nomes de interface, não o estado delas.
      </p>
      <p className="mt-1 text-sm text-[var(--netops-muted)]" aria-label="Capacidades NAPALM">
        {capacidades.suportada
          ? `Driver ${capacidades.napalmDriver}: ${capacidades.getters.filter((g) => g.disponivel).map((g) => g.getter).join(", ")}.`
          : `Plataforma ${platformId} sem getters NAPALM neste produto.`}
      </p>
      {podeValidar && pode("get_facts") && (
        <button
          type="button"
          className="mt-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
          disabled={ocupado}
          onClick={() => void coletar()}
        >
          Coletar fatos
        </button>
      )}
      {podeValidar && pode("get_interfaces") && (
        <button
          type="button"
          className="mt-2 ml-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
          disabled={ocupado}
          onClick={() => void coletarInterfaces()}
        >
          Coletar interfaces
        </button>
      )}
      {podeValidar && pode("get_route_to") && (
        <label className="mt-2 ml-2 text-sm text-[var(--netops-muted)]">
          Prefixo IPv4
          <input
            aria-label="Prefixo IPv4"
            className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
            value={prefixo}
            onChange={(evento) => setPrefixo(evento.target.value)}
          />
        </label>
      )}
      {podeValidar && pode("get_route_to") && (
        <button
          type="button"
          className="mt-2 ml-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
          disabled={ocupado}
          onClick={() => void coletarRotas()}
        >
          Coletar rotas
        </button>
      )}
      {podeValidar && pode("get_bgp_neighbors") && (
        <button
          type="button"
          className="mt-2 ml-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
          disabled={ocupado}
          onClick={() => void coletarVizinhos()}
        >
          Coletar vizinhos BGP
        </button>
      )}
      {erro && <p className="mt-2 text-sm text-red-800 dark:text-red-300">{erro}</p>}
      {fatos && (
        <dl className="mt-2 grid grid-cols-2 gap-1 text-sm text-[var(--netops-text)]">
          <dt>Resultado</dt>
          <dd>{fatos.outcome}</dd>
          <dt>Coletado em</dt>
          <dd>{fatos.collectedAt}</dd>
          <dt>Hostname</dt>
          <dd>{fatos.hostname ?? "—"}</dd>
          <dt>Fabricante</dt>
          <dd>{fatos.vendor ?? "—"}</dd>
          <dt>Modelo</dt>
          <dd>{fatos.model ?? "—"}</dd>
          <dt>Versão</dt>
          <dd>{fatos.osVersion ?? "—"}</dd>
          <dt>Número de série</dt>
          <dd>{fatos.serialNumber ?? "—"}</dd>
          <dt>Uptime (s)</dt>
          <dd>{fatos.uptimeSeconds ?? "—"}</dd>
          <dt>Interfaces</dt>
          <dd>{fatos.interfaceNames.join(", ") || "—"}</dd>
          {fatos.sanitizedError && (
            <>
              <dt>Erro</dt>
              <dd>{fatos.sanitizedError}</dd>
            </>
          )}
        </dl>
      )}
      {interfaces && (
        <div className="mt-3">
          <h4 className="text-sm font-medium text-[var(--netops-text)]">Interfaces NAPALM get_interfaces</h4>
          <p className="text-sm text-[var(--netops-muted)]">
            Fonte: {interfaces.source}. Coletado em {interfaces.collectedAt}. Resultado {interfaces.outcome}.
          </p>
          {interfaces.sanitizedError && (
            <p className="text-sm text-red-800 dark:text-red-300">{interfaces.sanitizedError}</p>
          )}
          <ul className="mt-1 text-sm text-[var(--netops-text)]">
            {interfaces.interfaces.map((item) => (
              <li key={item.name}>
                {item.name}: {item.isUp === null ? "estado ausente" : item.isUp ? "up" : "down"}
                {item.description ? ` — ${item.description}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {rota && (
        <p className="mt-2 text-sm text-[var(--netops-text)]">
          Rotas NAPALM {rota.source}. {rota.outcome}. {rota.collectedAt}. {rota.destination ?? "sem prefixo"} via {rota.nextHop ?? "—"}.
          {rota.sanitizedError ? ` ${rota.sanitizedError}` : ""}
        </p>
      )}
      {vizinho && (
        <p className="mt-2 text-sm text-[var(--netops-text)]">
          Vizinhos BGP {vizinho.source}. {vizinho.outcome}. {vizinho.collectedAt}. Par {vizinho.peer ?? "—"}.
          {vizinho.sanitizedError ? ` ${vizinho.sanitizedError}` : ""}
        </p>
      )}
    </section>
  );
}
