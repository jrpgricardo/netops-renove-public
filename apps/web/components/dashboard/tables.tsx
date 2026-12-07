import Link from "next/link";
import type { IncidentePainel, MudancaPainel } from "@/lib/ops/painel.js";
import {
  IncidentStateBadge,
  PlanStatusBadge,
  RiskDot,
  SeverityBadge,
  relativeTime,
} from "./badges";

export function IncidentesTable({ items }: { items: IncidentePainel[] }) {
  if (items.length === 0) {
    return (
      <div className="netops-empty py-10" data-testid="incidentes-empty">
        Nenhum incidente em andamento. Quando houver, severidade e status aparecem aqui.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto" data-testid="incidentes-table">
      <table className="min-w-full text-left text-sm">
        <thead className="text-[var(--netops-muted)]">
          <tr className="border-b border-[var(--netops-border)]">
            <th className="px-2 py-2 font-medium">ID</th>
            <th className="px-2 py-2 font-medium">Título</th>
            <th className="px-2 py-2 font-medium">Severidade</th>
            <th className="px-2 py-2 font-medium">Status</th>
            <th className="px-2 py-2 font-medium">Tempo</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-b border-[var(--netops-border)] last:border-0">
              <td className="whitespace-nowrap px-2 py-2 font-mono text-xs">
                <Link href={`/incidentes/${i.id}`} className="netops-link">
                  {i.id.slice(0, 8)}
                </Link>
              </td>
              <td className="min-w-[12rem] px-2 py-2" title={i.title}>
                <span className="line-clamp-2 break-words">{i.title}</span>
              </td>
              <td className="px-2 py-2">
                <SeverityBadge severity={i.severity} />
              </td>
              <td className="px-2 py-2">
                <IncidentStateBadge state={i.state} />
              </td>
              <td className="whitespace-nowrap px-2 py-2 text-[var(--netops-muted)]">
                {relativeTime(i.updatedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MudancasTable({ items }: { items: MudancaPainel[] }) {
  if (items.length === 0) {
    return (
      <div className="netops-empty py-10" data-testid="mudancas-empty">
        Nenhuma mudança em curso. Planos de automação do escopo aparecem aqui.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto" data-testid="mudancas-table">
      <table className="min-w-full text-left text-sm">
        <thead className="text-[var(--netops-muted)]">
          <tr className="border-b border-[var(--netops-border)]">
            <th className="px-2 py-2 font-medium">ID</th>
            <th className="px-2 py-2 font-medium">Título</th>
            <th className="px-2 py-2 font-medium">Status</th>
            <th className="px-2 py-2 font-medium">Risco</th>
          </tr>
        </thead>
        <tbody>
          {items.map((m) => (
            <tr key={m.id} className="border-b border-[var(--netops-border)] last:border-0">
              <td className="whitespace-nowrap px-2 py-2 font-mono text-xs">
                <Link href={`/automacao/${m.id}`} className="netops-link">
                  {m.id.slice(0, 8)}
                </Link>
              </td>
              <td className="min-w-[14rem] px-2 py-2" title={m.intentText ?? undefined}>
                <span className="line-clamp-2 break-words">
                  {m.intentText || "(sem intenção)"}
                </span>
              </td>
              <td className="px-2 py-2">
                <PlanStatusBadge status={m.status} />
              </td>
              <td className="px-2 py-2">
                <RiskDot blocking={m.hasBlockingConflicts} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
