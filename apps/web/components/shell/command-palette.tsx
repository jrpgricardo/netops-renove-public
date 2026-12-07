"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export type AlvoPaleta = {
  href: string;
  label: string;
  grupo: "tela" | "dispositivo";
};

export function filtrarAlvos(alvos: readonly AlvoPaleta[], consulta: string): AlvoPaleta[] {
  const q = consulta.trim().toLowerCase();
  const base = q
    ? alvos.filter((a) => a.label.toLowerCase().includes(q) || a.href.toLowerCase().includes(q))
    : [...alvos];
  return base.slice(0, 20);
}

export function CommandPalette({
  telas,
  aberto,
  onFechar,
}: {
  telas: readonly { href: string; label: string }[];
  aberto: boolean;
  onFechar: () => void;
}) {
  const router = useRouter();
  const tituloId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [consulta, setConsulta] = useState("");
  const [indice, setIndice] = useState(0);
  const [dispositivos, setDispositivos] = useState<AlvoPaleta[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto) return;
    setConsulta("");
    setIndice(0);
    setErro(null);
    inputRef.current?.focus();
    let cancelado = false;
    void (async () => {
      try {
        const res = await fetch("/api/devices", { headers: { Accept: "application/json" } });
        if (!res.ok) {
          if (!cancelado) setErro("Não foi possível listar os dispositivos.");
          return;
        }
        const corpo = (await res.json()) as { devices?: { id?: string; name?: string; site?: string }[] };
        if (cancelado) return;
        setDispositivos(
          (corpo.devices ?? [])
            .filter((d) => typeof d.id === "string" && typeof d.name === "string")
            .map((d) => ({
              href: `/dispositivos/${d.id}`,
              label: d.site ? `${d.name} · ${d.site}` : d.name!,
              grupo: "dispositivo" as const,
            })),
        );
      } catch {
        if (!cancelado) setErro("Não foi possível listar os dispositivos.");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [aberto]);

  const alvos = useMemo(() => {
    const telasAlvo: AlvoPaleta[] = telas.map((t) => ({ ...t, grupo: "tela" }));
    return filtrarAlvos([...telasAlvo, ...dispositivos], consulta);
  }, [telas, dispositivos, consulta]);

  useEffect(() => {
    setIndice(0);
  }, [consulta]);

  if (!aberto) return null;

  function ir(href: string) {
    onFechar();
    router.push(href);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]"
      data-testid="command-palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onFechar();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        className="w-full max-w-lg overflow-hidden rounded-lg border border-[var(--netops-border)] bg-[var(--netops-card)] shadow-lg"
      >
        <h2 id={tituloId} className="sr-only">
          Ir para uma tela ou dispositivo
        </h2>
        <input
          ref={inputRef}
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Telas e dispositivos…"
          className="w-full border-b border-[var(--netops-border)] bg-transparent px-4 py-3 text-sm text-[var(--netops-text)] outline-none"
          data-testid="command-palette-input"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onFechar();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndice((i) => Math.min(i + 1, Math.max(alvos.length - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndice((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && alvos[indice]) {
              e.preventDefault();
              ir(alvos[indice].href);
            }
          }}
        />
        <ul className="max-h-80 overflow-y-auto py-1 text-sm" data-testid="command-palette-lista">
          {alvos.length === 0 ? (
            <li className="px-4 py-3 text-[var(--netops-muted)]">Nenhum resultado neste escopo.</li>
          ) : (
            alvos.map((a, i) => (
              <li key={`${a.grupo}-${a.href}`}>
                <button
                  type="button"
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left ${
                    i === indice ? "bg-[var(--netops-bg)]" : ""
                  }`}
                  onMouseEnter={() => setIndice(i)}
                  onClick={() => ir(a.href)}
                >
                  <span>{a.label}</span>
                  <span className="text-xs text-[var(--netops-muted)]">
                    {a.grupo === "tela" ? "Tela" : "Dispositivo"}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
        {erro ? <p className="border-t border-[var(--netops-border)] px-4 py-2 text-xs text-[var(--netops-muted)]">{erro}</p> : null}
      </div>
    </div>
  );
}
