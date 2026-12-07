/**
 * Administração (Fase 1) — hub RBAC para links secundários do shell.
 */
import Link from "next/link";
import { SemEscopo } from "@/app/(org)/sem-escopo";
import { withPageScope } from "@/lib/api/page-scope.js";
import { decide } from "@/lib/rbac/engine.js";
import { ADMIN_LINKS } from "@/components/shell/nav-config";

export const dynamic = "force-dynamic";

export default async function AdministracaoPage() {
  const r = await withPageScope(async (tx, scope) => {
    // Mantém a transação aberta no escopo RLS mesmo sem SELECT aqui.
    await tx`select 1`;
    const perfil = { role: scope.principal.role, unitRestriction: scope.principal.unitRestriction };
    const links = ADMIN_LINKS.filter((c) => decide(perfil, c.action as never).allowed);
    return { links };
  });

  if (!r.ok) return <SemEscopo reason={r.reason} />;

  const { links } = r.data;

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6" data-testid="page-administracao">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Administração</h1>
        <p className="text-sm text-[var(--netops-muted)]">
          Configurações e cadastros do tenant — apenas o que o seu perfil pode ler.
        </p>
      </header>

      {links.length === 0 ? (
        <div className="netops-empty">Nenhuma área administrativa disponível para este perfil.</div>
      ) : (
        <ul className="divide-y divide-[var(--netops-border)] rounded-lg border border-[var(--netops-border)]">
          {links.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="flex items-center justify-between px-4 py-3 text-sm hover:bg-[var(--netops-bg-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
              >
                <span className="font-medium">{l.label}</span>
                <span className="text-[var(--netops-muted)]">→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
