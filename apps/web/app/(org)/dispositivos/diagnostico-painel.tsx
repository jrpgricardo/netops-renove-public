"use client";

import { useState } from "react";

export type AchadoUi = {
  codigo: string;
  severidade: string;
  resumo: string;
  fonte: string;
  occurredAt: string | null;
};

export function DiagnosticoPainel({
  deviceId,
  iniciais = null,
}: {
  deviceId: string;
  iniciais?: AchadoUi[] | null;
}) {
  const [achados, setAchados] = useState<AchadoUi[] | null>(iniciais);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregar() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch(`/api/devices/${deviceId}/diagnostico`);
      const json = (await resposta.json()) as { achados?: AchadoUi[]; erro?: string };
      if (!resposta.ok || !json.achados) {
        setErro(json.erro ?? "diagnostico_indisponivel");
        return;
      }
      setAchados(json.achados);
    } catch {
      setErro("diagnostico_indisponivel");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section aria-label="Diagnóstico guiado" className="netops-card mt-3">
      <h3 className="text-sm font-medium text-[var(--netops-text)]">Diagnóstico guiado (local)</h3>
      <p className="mt-1 text-sm text-[var(--netops-muted)]">
        Só dados já gravados. Não faz reachability nem consulta equipamento.
      </p>
      <button
        type="button"
        className="mt-2 rounded border border-[var(--netops-border)] px-3 py-1.5 text-sm text-[var(--netops-text)] disabled:opacity-50"
        disabled={ocupado}
        onClick={() => void carregar()}
      >
        Executar verificações
      </button>
      {erro && <p className="mt-2 text-sm text-red-800 dark:text-red-300">{erro}</p>}
      {achados && achados.length === 0 && (
        <p className="mt-2 text-sm text-[var(--netops-muted)]">Nenhum achado nas regras locais.</p>
      )}
      {achados && achados.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-[var(--netops-text)]">
          {achados.map((item) => (
            <li key={`${item.codigo}-${item.fonte}-${item.occurredAt ?? "x"}`}>
              [{item.severidade}] {item.resumo}
              {item.occurredAt ? ` · ${item.occurredAt}` : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
