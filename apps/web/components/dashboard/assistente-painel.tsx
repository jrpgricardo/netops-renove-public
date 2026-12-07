"use client";

import Link from "next/link";
import { useState } from "react";
import { CopilotoChat } from "@/components/copilot/copilot-chat";

const EXEMPLOS = [
  "Quais dispositivos sem coleta NAPALM?",
  "Resuma incidentes críticos abertos",
  "Há planos de mudança em execução?",
];

const ACOES = [
  { href: "/incidentes", label: "Analisar incidente", hint: "Lista operacional" },
  { href: "/mudancas", label: "Criar mudança", hint: "Fluxo de planos" },
  { href: "/dispositivos", label: "Verificar dispositivo", hint: "Inventário" },
  { href: "/copiloto", label: "Diagnóstico amplo", hint: "Workspace IA" },
] as const;

type Tab = "conversar" | "diagnostico" | "mudancas";

/** Painel lateral do Dashboard (mockup 04) — não cobre a bottom nav mobile. */
export function AssistentePainel({
  escopoLabel,
  permitido,
}: {
  escopoLabel: string;
  permitido: boolean;
}) {
  const [tab, setTab] = useState<Tab>("conversar");

  if (!permitido) {
    return (
      <aside
        className="hidden xl:flex xl:w-[340px] xl:shrink-0 xl:flex-col"
        aria-label="Assistente NetOps IA"
      >
        <div className="netops-empty sticky top-4">Sem permissão para o Copiloto neste perfil.</div>
      </aside>
    );
  }

  return (
    <aside
      className="hidden xl:flex xl:w-[340px] xl:shrink-0 xl:flex-col"
      aria-label="Assistente NetOps IA"
      data-testid="assistente-painel"
    >
      <div className="sticky top-4 flex max-h-[calc(100vh-5rem)] flex-col overflow-hidden rounded-lg border border-[var(--netops-border)] bg-[var(--netops-card)]">
        <header className="border-b border-[var(--netops-border)] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--netops-text)]">Assistente NetOps IA</h2>
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              Online
            </span>
          </div>
          <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--netops-muted)]">
            {escopoLabel}
          </p>
          <div className="mt-3 flex gap-1" role="tablist" aria-label="Modos do assistente">
            {(
              [
                ["conversar", "Conversar"],
                ["diagnostico", "Diagnóstico"],
                ["mudancas", "Mudanças"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`rounded-md px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] ${
                  tab === id
                    ? "bg-[var(--netops-accent)] text-white"
                    : "text-[var(--netops-muted)] hover:bg-[var(--netops-bg)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === "conversar" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {ACOES.map((a) => (
                  <Link
                    key={a.href}
                    href={a.href}
                    className="rounded-md border border-[var(--netops-border)] bg-[var(--netops-bg)] p-2 text-left hover:border-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                  >
                    <p className="text-xs font-medium text-[var(--netops-text)]">{a.label}</p>
                    <p className="text-[10px] text-[var(--netops-muted)]">{a.hint}</p>
                  </Link>
                ))}
              </div>
              <div>
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-[var(--netops-muted)]">
                  Exemplos
                </p>
                <ul className="space-y-1 text-xs text-[var(--netops-muted)]">
                  {EXEMPLOS.map((e) => (
                    <li key={e}>· {e}</li>
                  ))}
                </ul>
              </div>
              <div className="min-h-[280px] rounded-md border border-[var(--netops-border)]">
                <CopilotoChat />
              </div>
            </div>
          ) : null}

          {tab === "diagnostico" ? (
            <div className="space-y-3 text-sm">
              <p className="text-[var(--netops-muted)]">
                Diagnósticos usam o workspace completo do Copiloto (contexto + histórico).
              </p>
              <Link href="/copiloto" className="netops-btn-primary inline-flex">
                Abrir IA Assistente
              </Link>
              <Link href="/dispositivos" className="netops-link block">
                Ir ao inventário
              </Link>
            </div>
          ) : null}

          {tab === "mudancas" ? (
            <div className="space-y-3 text-sm">
              <p className="text-[var(--netops-muted)]">
                Planos e aprovações ficam em Mudanças / Automação — sem inventar progresso.
              </p>
              <Link href="/mudancas" className="netops-btn-primary inline-flex">
                Ver mudanças
              </Link>
              <Link href="/automacao" className="netops-link block">
                Abrir automação
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
