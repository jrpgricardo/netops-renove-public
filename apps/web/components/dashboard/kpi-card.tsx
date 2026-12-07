import Link from "next/link";
import type { ReactNode } from "react";
import type { VariacaoKpi } from "@/lib/ops/painel.js";

const ICON_BG: Record<string, string> = {
  green: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  red: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300",
  blue: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
};

export function KpiCard({
  titulo,
  valor,
  detalhe,
  href,
  linkLabel,
  icon,
  tone = "blue",
  variacao,
  serieLabel,
  variacaoTitulo = "vs. 24h anteriores",
}: {
  titulo: string;
  valor: string | number;
  detalhe?: string;
  href?: string;
  linkLabel?: string;
  icon: ReactNode;
  tone?: keyof typeof ICON_BG;
  variacao?: VariacaoKpi;
  /** Texto no lugar do percentual quando a série não se aplica ao valor. */
  serieLabel?: string;
  variacaoTitulo?: string;
}) {
  const delta =
    variacao && variacao.pct !== null
      ? `${variacao.pct > 0 ? "+" : ""}${variacao.pct}%`
      : null;
  const deltaTone =
    variacao && variacao.pct !== null
      ? variacao.pct > 0
        ? "text-red-700 dark:text-red-300"
        : variacao.pct < 0
          ? "text-emerald-700 dark:text-emerald-300"
          : "text-[var(--netops-muted)]"
      : "text-[var(--netops-muted)]";

  return (
    <article className="netops-card relative overflow-hidden" aria-label={titulo} data-testid="kpi-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
            {titulo}
          </h2>
          <p className="text-3xl font-semibold tracking-tight text-[var(--netops-text)]">{valor}</p>
        </div>
        <span
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${ICON_BG[tone]}`}
          aria-hidden
        >
          {icon}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {detalhe ? <span className="text-[var(--netops-muted)]">{detalhe}</span> : null}
        {delta !== null ? (
          <span className={`font-medium tabular-nums ${deltaTone}`} title={variacaoTitulo}>
            {delta}
          </span>
        ) : (
          <span className="text-xs text-[var(--netops-muted)]">
            {serieLabel ?? "sem série histórica"}
          </span>
        )}
      </div>
      {href && linkLabel ? (
        <p className="mt-3 text-sm">
          <Link href={href} className="netops-link">
            {linkLabel}
          </Link>
        </p>
      ) : null}
    </article>
  );
}

export function IconDevices() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}
export function IconIncidents() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    </svg>
  );
}
export function IconChanges() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 20V10M18 20V4M6 20v-4" />
    </svg>
  );
}
export function IconAlerts() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
