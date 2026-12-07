import { PlanosLista } from "@/components/automacao/planos-ui";
import { AwxSaudeBadge } from "@/components/automacao/awx-saude-badge";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";

export const dynamic = "force-dynamic";

export default async function AutomacaoPage() {
  const result = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    if (!decide(perfil, "automation.plan.read").allowed) {
      return { permitido: false as const, devices: [] as { id: string; name: string }[], verSaude: false };
    }
    const devices = await tx<{ id: string; name: string }[]>`
      select id, name from device
       where org_id = ${scope.orgId} and environment_id = ${scope.environmentId}
       order by name asc`;
    const verSaude = decide(perfil, "automation.awx.health.read").allowed;
    return { permitido: true as const, devices, verSaude };
  });

  if (!result.ok) return <SemEscopo reason={result.reason} />;
  if (!result.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA AUTOMAÇÃO]</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-[var(--netops-text)]">
      {result.data.verSaude ? <AwxSaudeBadge /> : null}
      <PlanosLista devices={result.data.devices} />
    </main>
  );
}
