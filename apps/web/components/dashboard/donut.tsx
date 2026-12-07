import type { FatiaDonut } from "@/lib/ops/painel.js";

/** Donut SVG puro — sem lib de chart (Fase 2). */
export function DonutChart({
  fatias,
  centro,
  size = 140,
  ariaLabel,
}: {
  fatias: FatiaDonut[];
  centro?: string;
  size?: number;
  ariaLabel: string;
}) {
  const total = fatias.reduce((s, f) => s + f.valor, 0);
  const r = size / 2 - 10;
  const c = size / 2;
  const stroke = 14;
  const circ = 2 * Math.PI * r;

  if (total === 0) {
    return (
      <div
        className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-start"
        aria-label={ariaLabel}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden="true"
          className="shrink-0"
        >
          <circle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke="var(--netops-border)"
            strokeWidth={stroke}
          />
          <text
            x={c}
            y={c}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-[var(--netops-muted)] text-sm"
            fontSize="13"
          >
            —
          </text>
        </svg>
        <p className="min-w-[10rem] text-xs text-[var(--netops-muted)]">Sem dados neste escopo</p>
      </div>
    );
  }

  let offset = 0;
  const arcs = fatias
    .filter((f) => f.valor > 0)
    .map((f) => {
      const len = (f.valor / total) * circ;
      const dash = `${len} ${circ - len}`;
      const el = (
        <circle
          key={f.chave}
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke={f.cor}
          strokeWidth={stroke}
          strokeDasharray={dash}
          strokeDashoffset={-offset}
          strokeLinecap="butt"
          transform={`rotate(-90 ${c} ${c})`}
        />
      );
      offset += len;
      return el;
    });

  return (
    <div className="@container w-full min-w-0" aria-label={ariaLabel}>
    <div
      className="flex w-full min-w-0 flex-col items-center gap-3 @md:flex-row @md:items-center @md:gap-5"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        className="shrink-0"
      >
        <title>{ariaLabel}</title>
        {arcs}
        <text
          x={c}
          y={c - 6}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--netops-text)"
          fontSize="18"
          fontWeight="600"
        >
          {centro ?? String(total)}
        </text>
        <text
          x={c}
          y={c + 14}
          textAnchor="middle"
          fill="var(--netops-muted)"
          fontSize="10"
        >
          total
        </text>
      </svg>
      <ul className="w-full min-w-0 flex-1 space-y-2 text-xs" data-testid="donut-legenda">
        {fatias.map((f) => {
          const pct = total > 0 ? Math.round((f.valor / total) * 100) : 0;
          return (
            <li
              key={f.chave}
              className="flex items-start gap-2 text-[var(--netops-text)]"
            >
              <span
                className="mt-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: f.cor }}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="block whitespace-normal break-words text-[var(--netops-muted)]">
                  {f.rotulo}
                </span>
                <span className="font-medium tabular-nums">
                  {f.valor} · {pct}%
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
    </div>
  );
}
