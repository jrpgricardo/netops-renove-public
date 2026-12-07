"use client";

import { useMemo, useState } from "react";

type Dispositivo = { id: string; name: string; site: string; tags: string[]; platformId: string };
type Estado = "pendente" | "em_andamento" | "concluido" | "falhou";
type Getter = "facts" | "interfaces" | "routes" | "neighbors";

export type LinhaConjuntoUi = {
  deviceId: string;
  name: string;
  estado: Estado;
  outcome: string | null;
  source: string | null;
  sanitizedError: string | null;
  collectedAt: string | null;
};

const ROTULO: Record<Estado, string> = {
  pendente: "Pendente",
  em_andamento: "Em andamento",
  concluido: "Concluído",
  falhou: "Falhou",
};

const LIMITE = 8;

export function NapalmConjuntoPainel({
  dispositivos,
  podeValidar,
  iniciais = [],
}: {
  dispositivos: Dispositivo[];
  podeValidar: boolean;
  iniciais?: LinhaConjuntoUi[];
}) {
  const [escolhidos, setEscolhidos] = useState<string[]>(iniciais.map((linha) => linha.deviceId));
  const [getter, setGetter] = useState<Getter>("facts");
  const [prefixo, setPrefixo] = useState("");
  const [filtroSite, setFiltroSite] = useState("");
  const [filtroTag, setFiltroTag] = useState("");
  const [filtroPlataforma, setFiltroPlataforma] = useState("");
  const [linhas, setLinhas] = useState<LinhaConjuntoUi[]>(iniciais);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const visiveis = useMemo(() => {
    const site = filtroSite.trim().toLowerCase();
    const tag = filtroTag.trim().toLowerCase();
    const plataforma = filtroPlataforma.trim().toLowerCase();
    return dispositivos.filter((item) => {
      if (site && item.site.toLowerCase() !== site) return false;
      if (tag && !item.tags.some((valor) => valor.toLowerCase() === tag)) return false;
      if (plataforma && item.platformId.toLowerCase() !== plataforma) return false;
      return true;
    });
  }, [dispositivos, filtroSite, filtroTag, filtroPlataforma]);

  function alternar(id: string) {
    setEscolhidos((atual) => {
      if (atual.includes(id)) return atual.filter((item) => item !== id);
      if (atual.length >= LIMITE) return atual;
      return [...atual, id];
    });
    setLinhas((atual) => {
      if (atual.some((linha) => linha.deviceId === id)) return atual;
      const nome = dispositivos.find((item) => item.id === id)?.name ?? id;
      return [...atual, {
        deviceId: id, name: nome, estado: "pendente", outcome: null,
        source: null, sanitizedError: null, collectedAt: null,
      }];
    });
  }

  function marcarFiltrados() {
    const ids = visiveis.slice(0, LIMITE).map((item) => item.id);
    setEscolhidos(ids);
    setLinhas(ids.map((id) => {
      const nome = dispositivos.find((item) => item.id === id)?.name ?? id;
      return {
        deviceId: id, name: nome, estado: "pendente" as const, outcome: null,
        source: null, sanitizedError: null, collectedAt: null,
      };
    }));
  }

  async function coletar() {
    setOcupado(true);
    setErro(null);
    setLinhas((atual) => atual.map((linha) => (
      escolhidos.includes(linha.deviceId) ? { ...linha, estado: "em_andamento" } : linha
    )));
    try {
      const resposta = await fetch("/api/devices/napalm-collection", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ getter, deviceIds: escolhidos, prefixo }),
      });
      const json = (await resposta.json()) as {
        linhas?: { deviceId: string; outcome: string; source: string; sanitizedError: string | null; collectedAt: string | null }[];
        erro?: string;
      };
      if (!resposta.ok || !json.linhas) {
        setErro(json.erro ?? "coleta_indisponivel");
        setLinhas((atual) => atual.map((linha) => (
          escolhidos.includes(linha.deviceId) ? { ...linha, estado: "falhou" } : linha
        )));
        return;
      }
      setLinhas(json.linhas.map((linha) => ({
        deviceId: linha.deviceId,
        name: dispositivos.find((item) => item.id === linha.deviceId)?.name ?? linha.deviceId,
        estado: linha.outcome === "falha" ? "falhou" : "concluido",
        outcome: linha.outcome,
        source: linha.source,
        sanitizedError: linha.sanitizedError,
        collectedAt: linha.collectedAt,
      })));
    } catch {
      setErro("coleta_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  if (!podeValidar) return null;
  return (
    <section aria-label="Coleta NAPALM do conjunto" className="netops-card">
      <h2 className="text-sm font-medium text-[var(--netops-text)]">Coleta NAPALM do conjunto</h2>
      <p className="mt-1 text-sm text-[var(--netops-muted)]">
        Um getter por vez, no máximo {LIMITE} dispositivos. Falha de um não apaga os outros.
      </p>
      <div className="mt-2 flex flex-wrap gap-2 text-sm text-[var(--netops-muted)]">
        <label>
          Site
          <input
            aria-label="Filtro por site"
            className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
            value={filtroSite}
            onChange={(evento) => setFiltroSite(evento.target.value)}
          />
        </label>
        <label>
          Tag
          <input
            aria-label="Filtro por tag"
            className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
            value={filtroTag}
            onChange={(evento) => setFiltroTag(evento.target.value)}
          />
        </label>
        <label>
          Plataforma
          <input
            aria-label="Filtro por plataforma"
            className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
            value={filtroPlataforma}
            onChange={(evento) => setFiltroPlataforma(evento.target.value)}
          />
        </label>
        <button
          type="button"
          className="rounded border border-[var(--netops-border)] px-2 py-1"
          onClick={marcarFiltrados}
        >
          Marcar filtrados
        </button>
      </div>
      <p className="mt-2 text-sm text-[var(--netops-muted)]" aria-label="Quantidade de alvos">
        Alvos selecionados: {escolhidos.length} (visível no filtro: {visiveis.length}).
      </p>
      <ul className="mt-2 space-y-1 text-sm text-[var(--netops-text)]">
        {visiveis.map((item) => (
          <li key={item.id}>
            <label>
              <input
                type="checkbox"
                className="mr-2"
                checked={escolhidos.includes(item.id)}
                onChange={() => alternar(item.id)}
              />
              {item.name}
              {item.site ? ` · ${item.site}` : ""}
            </label>
          </li>
        ))}
      </ul>
      <label className="mt-2 block text-sm text-[var(--netops-muted)]">
        Getter
        <select
          aria-label="Getter do conjunto"
          className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
          value={getter}
          onChange={(evento) => setGetter(evento.target.value as Getter)}
        >
          <option value="facts">get_facts</option>
          <option value="interfaces">get_interfaces</option>
          <option value="routes">get_route_to</option>
          <option value="neighbors">get_bgp_neighbors</option>
        </select>
      </label>
      {getter === "routes" && (
        <label className="mt-2 block text-sm text-[var(--netops-muted)]">
          Prefixo IPv4 do conjunto
          <input
            aria-label="Prefixo do conjunto"
            className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
            value={prefixo}
            onChange={(evento) => setPrefixo(evento.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="mt-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
        disabled={ocupado || escolhidos.length === 0}
        onClick={() => void coletar()}
      >
        Coletar conjunto ({escolhidos.length})
      </button>
      {erro && <p className="mt-2 text-sm text-red-800 dark:text-red-300">{erro}</p>}
      {linhas.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-[var(--netops-text)]">
          {linhas.map((linha) => (
            <li key={linha.deviceId}>
              {linha.name}: {ROTULO[linha.estado]}
              {linha.outcome ? ` · ${linha.outcome}` : ""}
              {linha.source ? ` · ${linha.source}` : ""}
              {linha.collectedAt ? ` · ${linha.collectedAt}` : ""}
              {linha.sanitizedError ? ` · ${linha.sanitizedError}` : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
