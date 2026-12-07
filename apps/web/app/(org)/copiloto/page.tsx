/**
 * T624 · Rota dedicada do Copiloto (ux-spec §1, §6; FR-017, FR-018) + B-047 galeria.
 *
 * Tela principal do assistente — o drawer cobre consulta rápida; aqui a conversa
 * ocupa a página. Mesma permissão (`copilot.query`), mesmo componente de chat.
 */
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { CopilotoWorkspace } from "@/components/copilot/copiloto-workspace";

export const dynamic = "force-dynamic";

export default async function CopilotoPage() {
  const r = await withPageScope(async (tx, scope) => {
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    const veredito = decide(perfil, "copilot.query");
    if (!veredito.allowed) return { permitido: false as const, escopoLabel: "" };

    const [org] = await tx<{ name: string }[]>`
      select name from organization where id = ${scope.orgId}`;
    const [env] = await tx<{ name: string }[]>`
      select name from environment where id = ${scope.environmentId}`;
    return {
      permitido: true as const,
      escopoLabel: `${org?.name ?? "—"} · ${env?.name ?? "—"}`,
    };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;
  if (!r.data.permitido) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-[var(--netops-text)]">
        <p className="font-mono text-sm">[SEM PERMISSÃO PARA COPILOTO]</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex h-[calc(100vh-4rem)] max-w-6xl flex-col gap-4 p-6 text-[var(--netops-text)]">
      <header className="netops-card flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Copiloto</h1>
          <p className="text-sm text-[var(--netops-muted)]">{r.data.escopoLabel}</p>
          <p className="max-w-2xl text-sm text-[var(--netops-muted)]">
            Consulta com evidências neste ambiente — nenhuma resposta dispara ação. Recomendações
            são checklist manual (FR-006).
          </p>
        </div>
        <p
          className="rounded border border-[var(--netops-border)] px-2 py-1 font-mono text-xs text-[var(--netops-accent-soft)]"
          data-testid="copiloto-ambiente-seguro"
        >
          [AMBIENTE SEGURO] · sem escrita
        </p>
      </header>
      <div className="min-h-0 flex-1 netops-card p-3">
        <CopilotoWorkspace />
      </div>
    </main>
  );
}
