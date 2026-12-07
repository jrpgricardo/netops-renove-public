import type { FatiaDonut } from "@/lib/ops/painel.js";

export function SeverityBars({ fatias, ariaLabel }: { fatias: FatiaDonut[]; ariaLabel: string }) {
  const max = Math.max(1, ...fatias.map((f) => f.valor));
  const vazio = fatias.every((f) => f.valor === 0);

  return (
    <div aria-label={ariaLabel} className="space-y-3">
      {vazio ? (
        <p className="py-8 text-center text-sm text-[var(--netops-muted)]">
          Nenhum incidente aberto neste escopo
        </p>
      ) : (
        <div className="flex h-36 items-end justify-around gap-3 px-2">
          {fatias.map((f) => {
            const h = Math.max(f.valor > 0 ? 8 : 0, Math.round((f.valor / max) * 120));
            return (
              <div key={f.chave} className="flex w-12 flex-col items-center gap-1">
                <span className="text-xs font-semibold tabular-nums text-[var(--netops-text)]">
                  {f.valor}
                </span>
                <div
                  className="w-8 rounded-t-md transition-all"
                  style={{ height: h, backgroundColor: f.cor }}
                  title={`${f.rotulo}: ${f.valor}`}
                />
                <span className="text-[10px] text-[var(--netops-muted)]">{f.rotulo}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
