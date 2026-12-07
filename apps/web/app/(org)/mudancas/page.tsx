/**
 * Mudanças (Fase 1) — lista planos de automação reais; detalhe em /automacao.
 * B-027: leitor não vê intent_text (mesmo critério de toPlanResponse).
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { toPlanResponse } from "@/lib/automacao/plans.js";
import type { AutomationPlan } from "@/lib/automacao/types.js";

export const dynamic = "force-dynamic";

type PlanoRow = {
  id: string;
  status: AutomationPlan["status"];
  intent_text: string;
  created_at: Date;
  conflict_count: number;
  has_blocking_conflicts: boolean;
  created_by: string;
  approved_by: string | null;
  sod_policy: AutomationPlan["sod_policy"];
  preview_hash: string | null;
  expires_at: Date | null;
  updated_at: Date;
  plan_structured: AutomationPlan["plan_structured"];
  impact_summary: AutomationPlan["impact_summary"];
};

type PlanoView = {
  id: string;
  status: string;
  created_at: string;
  conflict_count: number;
  intentLabel: string;
};

export default async function MudancasPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "automation.plan.read").allowed) return { permitido: false as const };

    const planos = await tx<PlanoRow[]>`
      select id, status, intent_text, created_at, conflict_count,
             has_blocking_conflicts, created_by, approved_by, sod_policy,
             preview_hash, expires_at, updated_at, plan_structured, impact_summary
        from automation_plan
       where org_id = ${scope.orgId}
         and environment_id = ${scope.environmentId}
       order by created_at desc
       limit 40`;

    const views: PlanoView[] = planos.map((p) => {
      const plan: AutomationPlan = {
        ...p,
        preview_hash: p.preview_hash ?? "",
        conflicts: [],
      };
      const masked = toPlanResponse(plan, scope.principal.role);
      const intent =
        "intent_text" in masked && typeof masked.intent_text === "string"
          ? masked.intent_text.slice(0, 120)
          : null;
      return {
        id: p.id,
        status: p.status,
        created_at: String(p.created_at),
        conflict_count: p.conflict_count,
        intentLabel: intent || "Intenção omitida para este perfil",
      };
    });

    return { permitido: true as const, planos: views };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="p-6">
        <p className="text-sm text-[var(--netops-muted)]">Sem permissão para mudanças.</p>
      </main>
    );
  }

  const { planos } = r.data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-6" data-testid="page-mudancas">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Mudanças</h1>
          <p className="text-sm text-[var(--netops-muted)]">
            Planos de automação neste ambiente (dados reais sob RLS).
          </p>
        </div>
        <Link href="/automacao" className="netops-btn-primary">
          Abrir automação
        </Link>
      </header>

      {planos.length === 0 ? (
        <div className="netops-empty">
          Nenhum plano ainda.{" "}
          <Link href="/automacao" className="netops-link">
            Criar no fluxo de automação
          </Link>
          .
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--netops-border)]">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-[var(--netops-bg-elevated)] text-[var(--netops-muted)]">
              <tr>
                <th className="px-3 py-2 font-medium">Intenção</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Conflitos</th>
                <th className="px-3 py-2 font-medium">Criado</th>
              </tr>
            </thead>
            <tbody>
              {planos.map((p) => (
                <tr key={p.id} className="border-t border-[var(--netops-border)]">
                  <td className="px-3 py-2">
                    <Link href={`/automacao/${p.id}`} className="netops-link">
                      {p.intentLabel}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{p.status}</td>
                  <td className="px-3 py-2">{p.conflict_count}</td>
                  <td className="px-3 py-2 text-[var(--netops-muted)]">{p.created_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
