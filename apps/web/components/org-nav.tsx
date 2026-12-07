import Link from "next/link";

export type OrgNavItem = {
  href: string;
  label: string;
};

/**
 * Shell NOC (B-039 / B-041) — marca + escopo + links cujo RBAC já foi
 * resolvido no layout. Landmark `<nav>` + foco visível (WCAG 2.4.7).
 */
export function OrgNav({
  items,
  escopoLabel,
}: {
  items: readonly OrgNavItem[];
  escopoLabel?: string;
}) {
  if (items.length === 0 && !escopoLabel) return null;
  return (
    <header className="border-b border-[var(--netops-border)] bg-[var(--netops-bg-elevated)]/95 px-6 py-3">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/painel"
            className="text-base font-semibold tracking-tight text-[var(--netops-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
          >
            NetOps
          </Link>
          {escopoLabel ? (
            <p
              className="text-xs text-[var(--netops-muted)]"
              data-testid="org-escopo-label"
            >
              {escopoLabel}
            </p>
          ) : null}
        </div>
        {items.length > 0 ? (
          <nav aria-label="Navegação da organização">
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-sm text-[var(--netops-accent-soft)] underline-offset-2 hover:underline focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
    </header>
  );
}
