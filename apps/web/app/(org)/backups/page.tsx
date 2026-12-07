/**
 * Backups (Fase 1) — evidências reais + dispositivos sem nó Oxidized.
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

export default async function BackupsPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "device.read").allowed) return { permitido: false as const };

    const evidencias = await tx<
      { id: string; device_id: string; device_name: string; captured_at: string; source: string }[]
    >`
      select e.id, e.device_id, d.name as device_name, e.captured_at::text, e.source
        from automation_device_backup_evidence e
        join device d on d.id = e.device_id
       where e.org_id = ${scope.orgId}
         and e.environment_id = ${scope.environmentId}
       order by e.captured_at desc
       limit 40`;

    const semOxidized = await tx<{ id: string; name: string }[]>`
      select d.id, d.name from device d
       where d.org_id = ${scope.orgId}
         and d.environment_id = ${scope.environmentId}
         and d.archived_at is null
         and not exists (
           select 1 from device_oxidized_node o where o.device_id = d.id
         )
       order by d.name asc
       limit 40`;

    return { permitido: true as const, evidencias, semOxidized };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para backups.</p>
      </main>
    );
  }

  const { evidencias, semOxidized } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-8 p-6" data-testid="page-backups">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Backups</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Evidências de backup operacional e dispositivos ainda sem vínculo Oxidized.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Evidências recentes</h2>
        {evidencias.length === 0 ? (
          <div className="netops-empty">Nenhuma evidência de backup neste ambiente.</div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--netops-border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--netops-bg-elevated)] text-[var(--netops-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Dispositivo</th>
                  <th className="px-3 py-2 font-medium">Fonte</th>
                  <th className="px-3 py-2 font-medium">Capturado</th>
                </tr>
              </thead>
              <tbody>
                {evidencias.map((e) => (
                  <tr key={e.id} className="border-t border-[var(--netops-border)]">
                    <td className="px-3 py-2">
                      <Link href={`/dispositivos/${e.device_id}`} className="netops-link">
                        {e.device_name}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{e.source}</td>
                    <td className="px-3 py-2 text-[var(--netops-muted)]">{e.captured_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sem nó Oxidized ({semOxidized.length})</h2>
        {semOxidized.length === 0 ? (
          <div className="netops-empty">Todos os dispositivos ativos têm vínculo Oxidized.</div>
        ) : (
          <ul className="divide-y divide-[var(--netops-border)] rounded-lg border border-[var(--netops-border)]">
            {semOxidized.map((d) => (
              <li key={d.id} className="px-4 py-2">
                <Link href={`/dispositivos/${d.id}`} className="netops-link">
                  {d.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
