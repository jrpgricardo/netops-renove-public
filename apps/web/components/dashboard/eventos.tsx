import Link from "next/link";
import type { EventoOperacional } from "@/lib/ops/eventos.js";
import { relativeTime } from "./badges";

const DOT: Record<string, string> = {
  alta: "bg-red-500",
  aviso: "bg-amber-500",
  info: "bg-emerald-500",
};

export function EventosRecentes({ items }: { items: EventoOperacional[] }) {
  if (items.length === 0) {
    return (
      <div className="netops-empty py-8" data-testid="eventos-empty">
        Sem eventos recentes neste ambiente.
      </div>
    );
  }
  return (
    <ul className="space-y-3" data-testid="eventos-lista">
      {items.map((ev) => (
        <li key={ev.id} className="flex gap-3 text-sm">
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[ev.severity] ?? "bg-slate-400"}`}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="text-[var(--netops-text)]">{ev.summary}</p>
            <p className="mt-0.5 font-mono text-[11px] text-[var(--netops-muted)]">
              {relativeTime(ev.occurredAt)} · {ev.kind}
              {ev.incidentId ? (
                <>
                  {" · "}
                  <Link href={`/incidentes/${ev.incidentId}`} className="netops-link">
                    {ev.incidentId.slice(0, 8)}
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
