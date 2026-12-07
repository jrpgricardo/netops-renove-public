"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/painel", label: "Hoje" },
  { href: "/dispositivos", label: "Inventário" },
  { href: "/incidentes", label: "Incidentes" },
  { href: "/mudancas", label: "Mudanças" },
  { href: "/copiloto", label: "IA" },
] as const;

/** Bottom nav mobile (mockups 10/13). */
export function MobileBottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navegação móvel"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--netops-border)] bg-[var(--netops-bg-elevated)] pb-[env(safe-area-inset-bottom)] md:hidden"
      data-testid="mobile-bottom-nav"
    >
      <ul className="flex h-14 items-stretch justify-around">
        {TABS.map((t) => {
          const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                className={`flex flex-col items-center px-1 py-2 text-[11px] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)] ${
                  active ? "font-semibold text-[var(--netops-accent)]" : "text-[var(--netops-muted)]"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
