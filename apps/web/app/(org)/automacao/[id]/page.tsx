import { PlanoDetalhe } from "@/components/automacao/planos-ui";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

export default async function AutomacaoPlanoPage({ params }: { params: Promise<{ id: string }> }) {
  const result = await withPageScope(async (_tx, scope) => {
    await Promise.resolve();
    return {
      permitido: decide(
        { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
        "automation.plan.read",
      ).allowed,
      podeAprovar: decide(
        { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
        "automation.plan.approve",
      ).allowed,
      podeExecutar: decide(
        { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
        "automation.plan.execute",
      ).allowed,
      podeBatfishValidar: decide(
        { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction },
        "batfish.validate",
      ).allowed,
      currentUserId: String(scope.principal.userId),
    };
  });
  if (!result.ok) return <SemEscopo reason={result.reason} />;
  if (!result.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA AUTOMAÇÃO]</p>
      </main>
    );
  }
  const { id } = await params;
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      <PlanoDetalhe
        id={id}
        podeAprovar={result.data.podeAprovar}
        podeExecutar={result.data.podeExecutar}
        podeBatfishValidar={result.data.podeBatfishValidar}
        currentUserId={result.data.currentUserId}
      />
    </main>
  );
}
