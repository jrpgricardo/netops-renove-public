import Link from "next/link";
import type { BackupRecente, FatiaDonut } from "@/lib/ops/painel.js";
import { DonutChart } from "./donut";
import { relativeTime } from "./badges";

export function BackupPanel({
  status,
  ultimos,
  pctVinculo,
}: {
  status: FatiaDonut[];
  ultimos: BackupRecente[];
  pctVinculo: number | null;
}) {
  return (
    <div className="space-y-4" data-testid="backup-panel">
      <DonutChart
        fatias={status}
        centro={pctVinculo === null ? "—" : `${pctVinculo}%`}
        ariaLabel="Status de backup Oxidized"
        size={120}
      />
      <div>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--netops-muted)]">
          Últimos backups
        </h3>
        {ultimos.length === 0 ? (
          <p className="netops-empty py-6">
            Nenhuma evidência de backup registrada neste ambiente.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {ultimos.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2">
                <Link href={`/dispositivos/${b.deviceId}`} className="netops-link truncate">
                  {b.deviceName}
                </Link>
                <span className="shrink-0 text-xs text-[var(--netops-muted)]">
                  {relativeTime(b.capturedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm">
          <Link href="/backups" className="netops-link">
            Ver backups
          </Link>
        </p>
      </div>
    </div>
  );
}
