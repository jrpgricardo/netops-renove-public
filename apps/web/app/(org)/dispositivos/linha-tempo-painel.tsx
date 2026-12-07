"use client";

import { useEffect, useState } from "react";

export type EventoLinhaTempoUi = {
  occurredAt: string;
  kind: string;
  source: string;
  outcome: string | null;
  summary: string;
};

export function LinhaTempoPainel({
  deviceId,
  iniciais = [],
}: {
  deviceId: string;
  iniciais?: EventoLinhaTempoUi[];
}) {
  const [eventos, setEventos] = useState<EventoLinhaTempoUi[]>(iniciais);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (iniciais.length > 0) return;
    let ativo = true;
    void (async () => {
      try {
        const resposta = await fetch(`/api/devices/${deviceId}/timeline`);
        const json = (await resposta.json()) as { eventos?: EventoLinhaTempoUi[]; erro?: string };
        if (!ativo) return;
        if (!resposta.ok || !json.eventos) {
          setErro(json.erro ?? "linha_tempo_indisponivel");
          return;
        }
        setEventos(json.eventos);
      } catch {
        if (ativo) setErro("linha_tempo_indisponivel");
      }
    })();
    return () => {
      ativo = false;
    };
  }, [deviceId, iniciais.length]);

  return (
    <section aria-label="Linha do tempo do dispositivo" className="netops-card mt-3">
      <h3 className="text-sm font-medium text-[var(--netops-text)]">Linha do tempo</h3>
      <p className="mt-1 text-sm text-[var(--netops-muted)]">
        Eventos locais já gravados. Não consulta equipamento nem Oxidized ao abrir.
      </p>
      {erro && <p className="mt-2 text-sm text-red-800 dark:text-red-300">{erro}</p>}
      {eventos.length === 0 && !erro ? (
        <p className="mt-2 text-sm text-[var(--netops-muted)]">Nenhum evento local ainda.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm text-[var(--netops-text)]">
          {eventos.map((evento) => (
            <li key={`${evento.occurredAt}-${evento.source}-${evento.summary}`}>
              {evento.occurredAt} · {evento.summary}
              {evento.outcome ? ` · ${evento.outcome}` : ""}
              {` · ${evento.source}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
