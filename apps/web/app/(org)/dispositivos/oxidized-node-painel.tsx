"use client";

import { useState } from "react";
import { linhasDeDiff } from "@/lib/devices/oxidized-mascara.js";
import type { ConectorNautobotUi } from "./types.js";

type Vinculo = {
  connectorId: string;
  nodeName: string;
  nodeGroup: string | null;
};

type Versao = { oid: string; date: string | null };

type LinhaClassificada = {
  linha: string;
  categoria: string;
  sensivel: boolean;
  motivoSensivel: string | null;
};

type Leitura = {
  state: string;
  status: string | null;
  time: string | null;
  history: string;
  versions: Versao[];
  added: string[];
  removed: string[];
  lines?: string[];
  maskingIncomplete: boolean;
  sanitizedError: string | null;
  classification?: {
    added: LinhaClassificada[];
    removed: LinhaClassificada[];
    categorias: string[];
    temSensivel: boolean;
  };
};

const btn =
  "rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] hover:bg-[var(--netops-card)] disabled:opacity-50";

function rotuloStatus(status: string | null): string {
  if (status === "success") return "Sucesso na última coleta";
  if (status === "never") return "Nunca executado";
  if (!status) return "Não informado";
  return status;
}

export function OxidizedNodePainel({
  deviceId,
  conectores,
  podeAtualizar,
  podeLer,
}: {
  deviceId: string;
  conectores: ConectorNautobotUi[];
  podeAtualizar: boolean;
  podeLer: boolean;
}) {
  const [vinculo, setVinculo] = useState<Vinculo | null | undefined>(undefined);
  const [connectorId, setConnectorId] = useState(conectores[0]?.id ?? "");
  const [nodeName, setNodeName] = useState("");
  const [nodeGroup, setNodeGroup] = useState("");
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [oidA, setOidA] = useState("");
  const [oidB, setOidB] = useState("");
  const [filtroTermo, setFiltroTermo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregarVinculo() {
    setOcupado(true);
    setErro(null);
    const resposta = await fetch(`/api/devices/${deviceId}/oxidized-node`);
    const corpo = (await resposta.json()) as { vinculo?: Vinculo | null; error?: string };
    setOcupado(false);
    if (!resposta.ok) {
      setErro(corpo.error ?? "Falha ao consultar o vínculo.");
      return;
    }
    setVinculo(corpo.vinculo ?? null);
    if (corpo.vinculo) {
      setConnectorId(corpo.vinculo.connectorId);
      setNodeName(corpo.vinculo.nodeName);
      setNodeGroup(corpo.vinculo.nodeGroup ?? "");
    }
  }

  async function salvar() {
    setOcupado(true);
    setErro(null);
    const resposta = await fetch(`/api/devices/${deviceId}/oxidized-node`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        connectorId,
        nodeName,
        nodeGroup: nodeGroup.trim() === "" ? null : nodeGroup.trim(),
      }),
    });
    const corpo = (await resposta.json()) as { vinculo?: Vinculo; error?: string };
    setOcupado(false);
    if (!resposta.ok || !corpo.vinculo) {
      setErro(corpo.error ?? "Não foi possível salvar o vínculo.");
      return;
    }
    setVinculo(corpo.vinculo);
  }

  async function consultar(modo: "status" | "diff" | "versao") {
    setOcupado(true);
    setErro(null);
    const corpoPedido =
      modo === "diff" ? { oidA, oidB }
      : modo === "versao" ? { oidView: oidA }
      : {};
    const resposta = await fetch(`/api/devices/${deviceId}/oxidized-node/leitura`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpoPedido),
    });
    const corpo = (await resposta.json()) as Leitura & { error?: string };
    setOcupado(false);
    if (!resposta.ok) {
      setErro(corpo.error === "vinculo_ausente" ? "Nenhum nó vinculado." : (corpo.error ?? "Falha na leitura."));
      return;
    }
    setLeitura(corpo);
  }

  return (
    <section className="netops-card mt-3 space-y-3 text-sm" aria-label="Backup Oxidized">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Backup Oxidized</h3>
        {vinculo === undefined && (
          <button type="button" className={btn} disabled={ocupado} onClick={() => void carregarVinculo()}>
            Ver vínculo
          </button>
        )}
      </div>

      {vinculo === null && (
        <p className="text-[var(--netops-muted)]">
          Nenhum nó Oxidized vinculado. Isso não significa ausência de backup.
        </p>
      )}

      {podeAtualizar && vinculo !== undefined && (
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-[var(--netops-muted)]">Conector</span>
            <select
              className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
              value={connectorId}
              onChange={(e) => setConnectorId(e.target.value)}
            >
              {conectores.map((c) => (
                <option key={c.id} value={c.id}>
                  Oxidized {c.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--netops-muted)]">Nó</span>
            <input
              className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
              value={nodeName}
              onChange={(e) => setNodeName(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--netops-muted)]">Grupo</span>
            <input
              className="w-full rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1"
              value={nodeGroup}
              onChange={(e) => setNodeGroup(e.target.value)}
            />
          </label>
          <button type="button" className={btn} disabled={ocupado || conectores.length === 0} onClick={() => void salvar()}>
            Salvar vínculo
          </button>
        </div>
      )}

      {podeLer && vinculo && (
        <div className="space-y-2">
          <button type="button" className={btn} disabled={ocupado} onClick={() => void consultar("status")}>
            Consultar status e versões
          </button>
          {leitura && (
            <div className="space-y-2">
              {leitura.state === "indisponivel" || leitura.state === "autenticacao_recusada" ? (
                <p>Conector indisponível. Isso não é sucesso de backup.</p>
              ) : leitura.state === "no_ausente" ? (
                <p>O nó vinculado não aparece no Oxidized. Isso não é ausência de backup.</p>
              ) : (
                <>
                  <p>Status: {rotuloStatus(leitura.status)}</p>
                  <p>Instante: {leitura.time ?? "Não informado"}</p>
                </>
              )}
              {leitura.history === "indisponivel" && leitura.state === "disponivel" && (
                <p>Histórico não disponível nesta configuração</p>
              )}
              {leitura.history === "disponivel" && leitura.versions.length === 0 && (
                <p>Nenhuma versão registrada.</p>
              )}
              {leitura.versions.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <select aria-label="Versão A" className="rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1" value={oidA} onChange={(e) => setOidA(e.target.value)}>
                    <option value="">Versão A</option>
                    {leitura.versions.map((v) => (
                      <option key={v.oid} value={v.oid}>
                        {v.oid.slice(0, 8)} · {v.date ?? "Não informado"}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Versão B" className="rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] px-2 py-1" value={oidB} onChange={(e) => setOidB(e.target.value)}>
                    <option value="">Versão B</option>
                    {leitura.versions.map((v) => (
                      <option key={`b-${v.oid}`} value={v.oid}>
                        {v.oid.slice(0, 8)} · {v.date ?? "Não informado"}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={btn} disabled={ocupado || !oidA || !oidB} onClick={() => void consultar("diff")}>
                    Comparar
                  </button>
                  <button type="button" className={btn} disabled={ocupado || !oidA} onClick={() => void consultar("versao")}>
                    Ver versão A mascarada
                  </button>
                </div>
              )}
              {(leitura.lines?.length ?? 0) > 0 && (
                <div className="space-y-1">
                  <p className="text-[var(--netops-muted)]">Configuração mascarada (até 500 linhas). Não é o texto bruto.</p>
                  {leitura.maskingIncomplete && (
                    <p role="status">Comparação ou visão parcial: linhas sensíveis fora do formato conhecido foram omitidas.</p>
                  )}
                  <pre className="max-h-64 overflow-auto rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 font-mono text-xs text-[var(--netops-muted)]">
                    {leitura.lines!.join("\n")}
                  </pre>
                </div>
              )}
              <DiffClassificado
                leitura={leitura}
                filtroTermo={filtroTermo}
                onFiltro={setFiltroTermo}
              />
            </div>
          )}
        </div>
      )}
      {erro && <p role="alert">{erro}</p>}
    </section>
  );
}

function DiffClassificado({
  leitura,
  filtroTermo,
  onFiltro,
}: {
  leitura: Leitura;
  filtroTermo: string;
  onFiltro: (valor: string) => void;
}) {
  const removidasBase = leitura.classification?.removed
    ?? linhasDeDiff(leitura.removed).map((linha) => ({
      linha, categoria: "desconhecida", sensivel: false, motivoSensivel: null,
    }));
  const incluidasBase = leitura.classification?.added
    ?? linhasDeDiff(leitura.added).map((linha) => ({
      linha, categoria: "desconhecida", sensivel: false, motivoSensivel: null,
    }));
  const termo = filtroTermo.trim().toLowerCase();
  const removidas = termo
    ? removidasBase.filter((item) => item.linha.toLowerCase().includes(termo))
    : removidasBase;
  const incluidas = termo
    ? incluidasBase.filter((item) => item.linha.toLowerCase().includes(termo))
    : incluidasBase;
  const parcial =
    leitura.maskingIncomplete ||
    linhasDeDiff(leitura.removed).length !== leitura.removed.length ||
    linhasDeDiff(leitura.added).length !== leitura.added.length;

  return (
    <>
      {parcial && (
        <p role="status">
          Comparação parcial. Linhas omitidas não aparecem como inclusão nem remoção. Isso
          não significa que as configurações sejam idênticas.
        </p>
      )}
      {(removidasBase.length > 0 || incluidasBase.length > 0) && (
        <>
          <label className="mt-2 block text-sm text-[var(--netops-muted)]">
            Filtrar por termo
            <input
              aria-label="Filtrar diff por termo"
              className="ml-2 rounded border border-[var(--netops-border)] bg-transparent px-2 py-1"
              value={filtroTermo}
              onChange={(evento) => onFiltro(evento.target.value)}
            />
          </label>
          {leitura.classification && (
            <p className="mt-1 text-sm text-[var(--netops-muted)]" aria-label="Classificação do diff">
              Categorias: {leitura.classification.categorias.join(", ") || "nenhuma"}.
              {leitura.classification.temSensivel
                ? " Há mudança marcada para revisão humana."
                : " Nenhuma mudança sensível detectada pelas regras iniciais."}
            </p>
          )}
          <pre
            className="mt-2 max-h-64 overflow-auto rounded border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 font-mono text-xs"
            data-testid="oxidized-diff-mascarado"
          >
            {removidas.map((item) => (
              `- [${item.categoria}${item.sensivel ? ", sensível" : ""}] ${item.linha}`
            )).join("\n")}
            {removidas.length > 0 && incluidas.length > 0 ? "\n" : ""}
            {incluidas.map((item) => (
              `+ [${item.categoria}${item.sensivel ? ", sensível" : ""}] ${item.linha}`
            )).join("\n")}
          </pre>
        </>
      )}
    </>
  );
}
