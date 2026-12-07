import type { PontoColeta } from "@/lib/ops/serie-coleta.js";

/** Linha de tendência só com pontos reais. Menos de dois dias = estado vazio cinza. */
export function Sparkline({ pontos }: { pontos: PontoColeta[] }) {
  if (pontos.length < 2) {
    return (
      <p className="netops-empty py-6" data-testid="sparkline-vazio">
        Sem série histórica de coleta neste escopo.
      </p>
    );
  }

  const w = 280;
  const h = 64;
  const pad = 4;
  const step = (w - pad * 2) / (pontos.length - 1);
  const coords = pontos.map((p, i) => {
    const x = pad + i * step;
    const y = pad + (1 - p.pct / 100) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <div data-testid="sparkline-coleta">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-16 w-full"
        role="img"
        aria-label={`Tendência de coleta, ${pontos.length} dias com dado`}
      >
        <polyline
          fill="none"
          stroke="#94a3b8"
          strokeWidth="2"
          points={coords.join(" ")}
        />
      </svg>
      <p className="mt-1 text-xs text-[var(--netops-muted)]">
        {pontos[0]?.dia} – {pontos[pontos.length - 1]?.dia} · último dia {pontos[pontos.length - 1]?.pct}% ({pontos[pontos.length - 1]?.ok}/{pontos[pontos.length - 1]?.total})
      </p>
    </div>
  );
}
