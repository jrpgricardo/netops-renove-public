/**
 * Playbooks (Fase 1) — catálogo real de automation_playbook.
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

export default async function PlaybooksPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "automation.plan.read").allowed) return { permitido: false as const };

    const playbooks = await tx<
      {
        id: string;
        name: string;
        slug: string;
        playbook_type: string;
        risk: string;
        homologation_status: string;
        active: boolean;
        updated_at: string;
      }[]
    >`
      select id, name, slug, playbook_type, risk, homologation_status, active,
             updated_at::text
        from automation_playbook
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
       order by name asc
       limit 100`;

    return { permitido: true as const, playbooks };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para playbooks.</p>
      </main>
    );
  }

  const { playbooks } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6" data-testid="page-playbooks">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Playbooks</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Playbooks homologados neste ambiente. Execução continua em{" "}
          <Link href="/automacao" className="netops-link">
            Automação
          </Link>
          .
        </p>
      </header>

      {playbooks.length === 0 ? (
        <div className="netops-empty">Nenhum playbook cadastrado neste ambiente.</div>
      ) : (
        <ul className="divide-y divide-[var(--netops-border)] rounded-lg border border-[var(--netops-border)]">
          {playbooks.map((pb) => (
            <li key={pb.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="font-medium">{pb.name}</p>
                <p className="text-xs text-[var(--netops-muted)]">
                  {pb.slug} · {pb.playbook_type} · risco {pb.risk} · {pb.homologation_status}
                  {pb.active ? "" : " · inativo"}
                </p>
              </div>
              <p className="text-xs text-[var(--netops-muted)]">{pb.updated_at}</p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
