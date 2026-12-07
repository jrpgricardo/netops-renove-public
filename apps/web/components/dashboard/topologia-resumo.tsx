import Link from "next/link";
import type { SiteTopologia } from "@/lib/ops/painel.js";

export function TopologiaResumo({ sites }: { sites: SiteTopologia[] }) {
  if (sites.length === 0) {
    return (
      <div className="netops-empty py-8" data-testid="topo-empty">
        Sem sites no inventário. Cadastre dispositivos com campo site para ver o mapa resumido.
      </div>
    );
  }

  const max = Math.max(1, ...sites.map((s) => s.dispositivos));

  return (
    <div className="space-y-4" data-testid="topo-resumo">
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-dashed border-[var(--netops-border)] bg-[var(--netops-bg)] p-4">
        <div className="rounded-full border border-[var(--netops-border)] bg-[var(--netops-card)] px-3 py-2 text-xs font-medium text-[var(--netops-muted)]">
          Escopo ativo
        </div>
        <span className="text-[var(--netops-muted)]" aria-hidden>
          →
        </span>
        <ul className="flex flex-wrap justify-center gap-2">
          {sites.map((s) => {
            const tone =
              s.dispositivos >= max
                ? "border-emerald-600/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                : "border-[var(--netops-border)] bg-[var(--netops-card)] text-[var(--netops-text)]";
            return (
              <li
                key={s.site}
                className={`rounded-lg border px-3 py-2 text-center text-xs ${tone}`}
              >
                <p className="font-medium">{s.site}</p>
                <p className="text-[var(--netops-muted)]">{s.dispositivos} disp.</p>
              </li>
            );
          })}
        </ul>
      </div>
      <p className="text-sm">
        <Link href="/topologia" className="netops-link">
          Abrir topologia
        </Link>
      </p>
    </div>
  );
}
